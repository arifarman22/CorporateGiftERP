import type { Business } from "@/generated/prisma/client";
import { badRequest } from "@/lib/api/errors";
import { DOC, nextDocNo } from "@/lib/doc-no";
import { getBooks } from "@/lib/books";
import { formatMoney, round2 } from "@/lib/money";
import type { Tx } from "@/lib/prisma/client";

/**
 * System accounts every module posts to. Created by the seed (prisma/seed.ts); more
 * accounts can be added under them in Finance › Chart of Accounts.
 */
export const ACC = {
  CASH: "1110",
  BANK: "1120",
  MOBILE_BANKING: "1130",
  RECEIVABLE: "1200",
  INVENTORY: "1300",
  /** Tax customers kept back and paid to the government in our name. */
  VAT_KEPT: "1410",
  AIT_KEPT: "1420",
  SALARY_ADVANCES: "1430",
  FIXED_ASSETS: "1500",
  DEPRECIATED: "1590",
  PAYABLE: "2100",
  VAT_PAYABLE: "2200",
  CUSTOMER_ADVANCES: "2300",
  SALARY_PAYABLE: "2400",
  SALARY_TAX: "2500",
  CAPITAL: "3100",
  RETAINED: "3200",
  SALES: "4100",
  SALES_RETURNS: "4190",
  COGS: "5100",
  DIRECT_COSTS: "5110",
  SAMPLE_COSTS: "5120",
  OPERATING: "5200",
  /** Rent, salary and bills; shared over the month's sales in the order results. */
  OFFICE: "5210",
  DEPRECIATION: "5300",
  ASSET_SALE: "5310",
  /** Group of the cash, bank and mobile accounts. */
  MONEY_GROUP: "1100",
} as const;

export type PostingLine = {
  account: string;
  debit?: number;
  credit?: number;
  partyType?: "CUSTOMER" | "SUPPLIER";
  partyId?: string;
  memo?: string;
};

export interface Posting {
  date: Date;
  business: Business;
  /** Our company it belongs to; null = common to all of them. */
  companyId: string | null;
  memo: string;
  sourceType: string;
  sourceId: string;
  sourceNo: string;
  createdBy?: string;
  lines: PostingLine[];
}

/** Account that money moves through for a payment method. */
export function cashAccountFor(method: "CASH" | "BANK" | "MOBILE_BANKING" | "CHEQUE"): string {
  if (method === "CASH") return ACC.CASH;
  if (method === "MOBILE_BANKING") return ACC.MOBILE_BANKING;
  return ACC.BANK;
}

/** Every account that holds money: the ones under "Cash and bank" (1100). */
export const MONEY_ACCOUNTS = { isGroup: false, parent: { code: ACC.MONEY_GROUP } };

/** The account a payment goes through: the one that was chosen, else the usual one of the method. */
export async function moneyAccount(tx: Tx, accountId: string | null | undefined, method: Parameters<typeof cashAccountFor>[0]) {
  const account = await tx.account.findFirst({ where: accountId ? { ...MONEY_ACCOUNTS, id: accountId, isActive: true } : { code: cashAccountFor(method) }, select: { id: true, code: true, name: true } });
  if (!account) throw badRequest("Choose an active cash, bank or mobile banking account.");
  return account;
}

/** Ledger source of a payment: a corrected version has an entry of its own, so the first one stays as it was. */
export const versionedId = (p: { id: string; version: number }) => (p.version > 1 ? `${p.id}:v${p.version}` : p.id);
/** The payment behind a ledger source. */
export const documentId = (sourceId: string) => sourceId.split(":v")[0];

/**
 * Posts a balanced journal entry for a module document, in the document's own transaction.
 * (sourceType, sourceId) is unique, so a document can never be posted twice (proposal §4).
 * Every line carries the business as its profit centre.
 */
export async function post(tx: Tx, posting: Posting, { correction = false } = {}) {
  await assertOpen(tx, posting.date);
  const lines = posting.lines
    .map((line) => ({ ...line, debit: round2(line.debit ?? 0), credit: round2(line.credit ?? 0) }))
    .filter((line) => line.debit !== 0 || line.credit !== 0);
  if (lines.length === 0) return null;

  const debit = round2(lines.reduce((t, l) => t + l.debit, 0));
  const credit = round2(lines.reduce((t, l) => t + l.credit, 0));
  if (debit !== credit) throw badRequest(`Journal does not balance (debit ${debit}, credit ${credit}).`);

  const codes = [...new Set(lines.map((l) => l.account))];
  const accounts = await tx.account.findMany({ where: { code: { in: codes } }, select: { id: true, code: true, name: true, isGroup: true, allowOverdraft: true, parent: { select: { code: true } } } });
  const idOf = new Map(accounts.map((a) => [a.code, a]));
  for (const code of codes) {
    const account = idOf.get(code);
    if (!account) throw badRequest(`Account ${code} is missing from the chart of accounts. Run the seed or add it in Finance.`);
    if (account.isGroup) throw badRequest(`Account ${code} is a group account and cannot be posted to.`);
  }

  const entry = await tx.journalEntry.create({
    data: {
      no: await nextDocNo(tx, DOC.JOURNAL, posting.date),
      date: posting.date,
      business: posting.business,
      companyId: posting.companyId,
      memo: posting.memo,
      sourceType: posting.sourceType,
      sourceId: posting.sourceId,
      sourceNo: posting.sourceNo,
      createdBy: posting.createdBy,
      lines: {
        create: lines.map((line) => ({
          accountId: idOf.get(line.account)!.id,
          debit: line.debit,
          credit: line.credit,
          business: posting.business,
          partyType: line.partyType,
          partyId: line.partyId,
          memo: line.memo,
        })),
      },
    },
  });
  // Taking a wrong entry back must always be possible, also when the money is gone since.
  if (!correction) {
    for (const account of accounts.sort((a, b) => a.code.localeCompare(b.code))) {
      if (account.parent?.code !== ACC.MONEY_GROUP || account.allowOverdraft) continue;
      const change = round2(lines.filter((l) => l.account === account.code).reduce((t, l) => t + l.debit - l.credit, 0));
      if (change < 0) await assertCovered(tx, account, change);
    }
  }
  return entry;
}

/** No entry can be made on or before the date the books are closed to. */
async function assertOpen(tx: Tx, date: Date) {
  const { closedTo } = await getBooks(tx);
  if (closedTo && date.toISOString().slice(0, 10) <= closedTo) {
    throw badRequest(`The books are closed up to ${closedTo.split("-").reverse().join("/")}. Use a later date, or ask the owner or general manager to reopen the period in Finance › Closing.`);
  }
}

/** Nothing can be paid from an account that does not hold it. `change` is already in the ledger. */
async function assertCovered(tx: Tx, account: { id: string; name: string }, change: number) {
  // Two payments at the same moment must not both use the same money.
  await tx.$queryRaw`SELECT "id" FROM "Account" WHERE "id" = ${account.id} FOR UPDATE`;
  const { _sum } = await tx.journalLine.aggregate({ where: { accountId: account.id }, _sum: { debit: true, credit: true } });
  const after = round2(Number(_sum.debit ?? 0) - Number(_sum.credit ?? 0));
  if (after < 0) throw badRequest(`${account.name} holds only ${formatMoney(round2(after - change))}, so ${formatMoney(-change)} cannot be paid from it. Choose another account, or enter its opening balance or a transfer first.`);
}

/**
 * Cancels a document's posting with an opposite entry (approved records are never deleted,
 * only corrected: proposal §6). The reversal is its own source "<type>:REVERSAL".
 */
export async function reverse(tx: Tx, sourceType: string, sourceId: string, date: Date, createdBy?: string) {
  const original = await tx.journalEntry.findUnique({
    where: { sourceType_sourceId: { sourceType, sourceId } },
    include: { lines: { include: { account: { select: { code: true } } } } },
  });
  if (!original) return null;
  return post(tx, {
    date,
    business: original.business!,
    companyId: original.companyId,
    memo: `Reversal of ${original.no}: ${original.memo ?? ""}`.trim(),
    sourceType: `${sourceType}:REVERSAL`,
    sourceId,
    sourceNo: original.sourceNo ?? original.no,
    createdBy,
    lines: original.lines.map((l) => ({
      account: l.account.code,
      debit: Number(l.credit),
      credit: Number(l.debit),
      partyType: (l.partyType as "CUSTOMER" | "SUPPLIER" | null) ?? undefined,
      partyId: l.partyId ?? undefined,
      memo: l.memo ?? undefined,
    })),
  }, { correction: true });
}
