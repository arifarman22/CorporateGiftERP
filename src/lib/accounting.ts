import type { Business } from "@/generated/prisma/client";
import { badRequest } from "@/lib/api/errors";
import { DOC, nextDocNo } from "@/lib/doc-no";
import { round2 } from "@/lib/money";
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
  PAYABLE: "2100",
  VAT_PAYABLE: "2200",
  CUSTOMER_ADVANCES: "2300",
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
export async function post(tx: Tx, posting: Posting) {
  const lines = posting.lines
    .map((line) => ({ ...line, debit: round2(line.debit ?? 0), credit: round2(line.credit ?? 0) }))
    .filter((line) => line.debit !== 0 || line.credit !== 0);
  if (lines.length === 0) return null;

  const debit = round2(lines.reduce((t, l) => t + l.debit, 0));
  const credit = round2(lines.reduce((t, l) => t + l.credit, 0));
  if (debit !== credit) throw badRequest(`Journal does not balance (debit ${debit}, credit ${credit}).`);

  const codes = [...new Set(lines.map((l) => l.account))];
  const accounts = await tx.account.findMany({ where: { code: { in: codes } }, select: { id: true, code: true, isGroup: true } });
  const idOf = new Map(accounts.map((a) => [a.code, a]));
  for (const code of codes) {
    const account = idOf.get(code);
    if (!account) throw badRequest(`Account ${code} is missing from the chart of accounts. Run the seed or add it in Finance.`);
    if (account.isGroup) throw badRequest(`Account ${code} is a group account and cannot be posted to.`);
  }

  return tx.journalEntry.create({
    data: {
      no: await nextDocNo(tx, DOC.JOURNAL, posting.date),
      date: posting.date,
      business: posting.business,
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
  });
}
