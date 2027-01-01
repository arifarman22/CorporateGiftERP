import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Period } from "@/features/finance/server";
import { companyIdFor } from "@/features/masters/companies";
import type { Business } from "@/generated/prisma/client";
import { ACC, documentId, MONEY_ACCOUNTS, moneyAccount, post, reverse } from "@/lib/accounting";
import { badRequest, notFound } from "@/lib/api/errors";
import type { Actor } from "@/lib/auth/actor";
import { DOC, nextDocNo } from "@/lib/doc-no";
import { formatMoney, num, round2 } from "@/lib/money";
import { ORDER_POS, poNumbers, type OrderPos } from "@/lib/po-numbers";
import { db, transaction, type Tx } from "@/lib/prisma/client";
import { dateField, optionalText, optionalUuid, requiredText, uuid } from "@/lib/validation";

// ─── Transactions in plain words ─────────────────────────────────────────────

const KIND: Record<string, { label: string; path?: string }> = {
  CUSTOMER_RECEIPT: { label: "Money received from customer", path: "/finance/receipts" },
  RECEIPT_ALLOCATION: { label: "Customer advance used on an invoice" },
  SUPPLIER_PAYMENT: { label: "Payment to supplier", path: "/purchase/payments" },
  GOODS_RECEIPT: { label: "Goods received from supplier" },
  GIFT_EXPENSE: { label: "Cost of an order" },
  GIFT_SAMPLE: { label: "Sample cost" },
  GIFT_DELIVERY: { label: "Goods delivered to customer", path: "/gifts/deliveries" },
  GIFT_INVOICE: { label: "Invoice to customer", path: "/gifts/invoices" },
  GIFT_CREDIT_NOTE: { label: "Credit note to customer" },
  OFFICE_EXPENSE: { label: "Office cost" },
  CUSTOMER_REFUND: { label: "Refund to customer" },
  FIXED_ASSET: { label: "Fixed asset" },
  DEPRECIATION: { label: "Depreciation" },
  ASSET_DISPOSAL: { label: "Fixed asset sold or scrapped" },
  SALARY_SHEET: { label: "Salary sheet" },
  SALARY_PAYMENT: { label: "Salaries paid" },
  SALARY_ADVANCE: { label: "Salary advance to employee" },
  MONEY_TRANSFER: { label: "Transfer between own accounts" },
  OPENING_BALANCE: { label: "Opening balance" },
  STOCK_ADJUSTMENT: { label: "Stock adjustment" },
  MANUAL: { label: "Journal voucher" },
};

const ENTRY = {
  orderBy: [{ date: "asc" as const }, { no: "asc" as const }],
  include: { lines: { orderBy: { debit: "desc" as const }, include: { account: { select: { id: true, code: true, name: true, type: true, parent: { select: { code: true } } } } } } },
};
type Entry = Awaited<ReturnType<typeof loadEntries>>[number];
const loadEntries = (where: { business?: Business; date?: { gte?: Date; lte?: Date }; lines?: object }) => db().journalEntry.findMany({ where, ...ENTRY });

async function partyNames(entries: Entry[]) {
  const ids = [...new Set(entries.flatMap((e) => e.lines.flatMap((l) => l.partyId ?? [])))];
  const pick = { where: { id: { in: ids } }, select: { id: true, name: true } };
  const [customers, suppliers] = await Promise.all([db().customer.findMany(pick), db().supplier.findMany(pick)]);
  return new Map([...customers, ...suppliers].map((p) => [p.id, p.name]));
}

function describe(e: Entry, names: Map<string, string>) {
  const [source, reversal] = (e.sourceType ?? "MANUAL").split(":");
  const kind = KIND[source] ?? { label: "Other" };
  const partyId = e.lines.find((l) => l.partyId)?.partyId;
  return {
    id: e.id,
    entryNo: e.no,
    date: e.date,
    kind: source,
    /** The entry that takes an earlier one back (a correction or cancellation). */
    reversal: !!reversal,
    label: reversal ? `Taken back: ${kind.label.toLowerCase()}` : kind.label,
    documentNo: source === "MANUAL" ? null : e.sourceNo,
    href: kind.path && e.sourceId ? `${kind.path}/${documentId(e.sourceId)}` : `/finance/journals/${e.id}`,
    party: partyId ? (names.get(partyId) ?? null) : null,
    memo: e.memo,
  };
}

/** Assets and costs grow with a debit; what we owe, own and sell with a credit. */
const change = (l: Entry["lines"][number]) => round2((l.account.type === "ASSET" || l.account.type === "EXPENSE" ? 1 : -1) * (num(l.debit) - num(l.credit)));

/** The PO numbers and order number behind each entry, by the id of its document. A payment can be for several orders. */
async function poNumbersOf(entries: Entry[]) {
  const ids = new Map<string, string[]>();
  for (const e of entries) {
    const source = e.sourceType?.split(":")[0];
    if (source && e.sourceId) ids.set(source, [...(ids.get(source) ?? []), documentId(e.sourceId)]);
  }
  const of = (source: string) => ({ id: { in: [...new Set(ids.get(source) ?? [])] } });
  const order = ORDER_POS;
  const ofOrder = { id: true, order };
  const receipt = { giftOrder: order, allocations: { select: { invoice: { select: { order } } } } };
  const po = { select: { no: true, giftOrder: order } };
  const [receipts, allocations, refunds, payments, grns, expenses, samples, deliveries, invoices, notes] = await Promise.all([
    db().customerReceipt.findMany({ where: of("CUSTOMER_RECEIPT"), select: { id: true, ...receipt } }),
    db().receiptAllocation.findMany({ where: of("RECEIPT_ALLOCATION"), select: { id: true, invoice: { select: { order } } } }),
    db().customerRefund.findMany({ where: of("CUSTOMER_REFUND"), select: { id: true, receipt: { select: receipt } } }),
    db().supplierPayment.findMany({ where: of("SUPPLIER_PAYMENT"), select: { id: true, po } }),
    db().goodsReceipt.findMany({ where: of("GOODS_RECEIPT"), select: { id: true, po } }),
    db().giftOrderExpense.findMany({ where: of("GIFT_EXPENSE"), select: ofOrder }),
    db().giftSample.findMany({ where: of("GIFT_SAMPLE"), select: { id: true, inquiry: { select: { orders: order } } } }),
    db().giftDelivery.findMany({ where: of("GIFT_DELIVERY"), select: ofOrder }),
    db().giftInvoice.findMany({ where: of("GIFT_INVOICE"), select: ofOrder }),
    db().giftCreditNote.findMany({ where: of("GIFT_CREDIT_NOTE"), select: ofOrder }),
  ]);
  const map = new Map<string, string[]>();
  const add = (id: string, orders: (OrderPos | null | undefined)[], own: string[] = []) => map.set(id, [...new Set([...own, ...orders.flatMap((o) => (o ? [...poNumbers(o), o.no] : []))])]);
  const ofReceipt = (r: { giftOrder: OrderPos | null; allocations: { invoice: { order: OrderPos } }[] }) => [r.giftOrder, ...r.allocations.map((a) => a.invoice.order)];
  for (const r of receipts) add(r.id, ofReceipt(r));
  for (const a of allocations) add(a.id, [a.invoice.order]);
  for (const r of refunds) add(r.id, ofReceipt(r.receipt));
  // One of our purchase orders is about that one, not about the others of the same sales order.
  for (const p of [...payments, ...grns]) if (p.po) add(p.id, [p.po.giftOrder && { ...p.po.giftOrder, purchaseOrders: [] }], [p.po.no]);
  for (const s of samples) add(s.id, s.inquiry?.orders ?? []);
  for (const row of [...expenses, ...deliveries, ...invoices, ...notes]) add(row.id, [row.order]);
  return map;
}

/** Every transaction of a period: what happened, with whom, and which accounts went up or down. */
export async function allTransactions({ from, to, business }: Period) {
  const entries = await loadEntries({ business, date: { gte: from, lte: to } });
  const [names, pos] = await Promise.all([partyNames(entries), poNumbersOf(entries)]);
  return entries.reverse().map((e) => {
    const lines = e.lines.map((l) => ({ id: l.id, code: l.account.code, account: l.account.name, type: l.account.type, money: l.account.parent?.code === ACC.MONEY_GROUP, change: change(l) }));
    return { ...describe(e, names), pos: (e.sourceId && pos.get(documentId(e.sourceId))) || [], amount: round2(e.lines.reduce((t, l) => t + num(l.debit), 0)), money: round2(lines.filter((l) => l.money).reduce((t, l) => t + l.change, 0)), lines };
  });
}

/** The cash, bank and mobile accounts, with every plus and minus of a period and the balance after it. An opening balance is no plus: it counts as what was there before. */
export async function moneyBook({ from, to, business }: Period) {
  const accounts = await db().account.findMany({ where: MONEY_ACCOUNTS, orderBy: { code: "asc" }, select: { id: true, code: true, name: true, accountNo: true, isActive: true, allowOverdraft: true } });
  const inMoney = { lines: { some: { account: MONEY_ACCOUNTS } } };
  const [before, all] = await Promise.all([
    db().journalLine.groupBy({ by: ["accountId"], where: { business, account: MONEY_ACCOUNTS, entry: { date: { lt: from } } }, _sum: { debit: true, credit: true } }),
    loadEntries({ business, date: { gte: from, lte: to }, ...inMoney }),
  ]);
  const isOpening = (e: Entry) => !!e.sourceType?.startsWith("OPENING_BALANCE");
  const entries = all.filter((e) => !isOpening(e));
  const names = await partyNames(entries);
  const opening = new Map(before.map((s) => [s.accountId, round2(num(s._sum.debit) - num(s._sum.credit))]));
  for (const l of all.filter(isOpening).flatMap((e) => e.lines)) opening.set(l.account.id, round2((opening.get(l.account.id) ?? 0) + change(l)));
  const state = new Map(accounts.map((a) => [a.id, { opening: opening.get(a.id) ?? 0, in: 0, out: 0, balance: opening.get(a.id) ?? 0 }]));
  const rows = entries.map((e) => {
    const changes: Record<string, number> = {};
    for (const l of e.lines) {
      const s = state.get(l.account.id);
      if (!s) continue;
      const value = change(l);
      changes[l.account.id] = round2((changes[l.account.id] ?? 0) + value);
      if (value > 0) s.in = round2(s.in + value);
      else s.out = round2(s.out - value);
      s.balance = round2(s.balance + value);
    }
    const balances = Object.fromEntries([...state].map(([id, s]) => [id, s.balance]));
    return { ...describe(e, names), changes, balances, total: round2(Object.values(balances).reduce((t, v) => t + v, 0)) };
  });
  // A closed account is shown only while it still says something.
  const used = accounts.filter((a) => a.isActive || state.get(a.id)!.opening || state.get(a.id)!.in || state.get(a.id)!.out);
  return { accounts: used.map((a) => { const { balance, ...s } = state.get(a.id)!; return { ...a, ...s, closing: balance }; }), rows };
}

/** What is in each cash, bank and mobile account now. */
export async function moneyBalances(business?: Business, client: Tx = db()) {
  const sums = await client.journalLine.groupBy({ by: ["accountId"], where: { business, account: MONEY_ACCOUNTS }, _sum: { debit: true, credit: true } });
  return new Map(sums.map((s) => [s.accountId, round2(num(s._sum.debit) - num(s._sum.credit))]));
}

// ─── Accounts, opening balances and transfers ────────────────────────────────

const balance = z.coerce.number({ error: "Enter a number" }).min(0, "Cannot be negative");
export const moneyAccountSchema = z.object({ name: requiredText("Account name"), accountNo: optionalText.optional(), opening: balance.default(0), date: dateField, companyId: optionalUuid, allowOverdraft: z.boolean().default(false) });

export function createMoneyAccount(input: z.infer<typeof moneyAccountSchema>, actor: Actor) {
  return transaction(async (tx) => {
    const group = await tx.account.findUnique({ where: { code: ACC.MONEY_GROUP }, select: { id: true } });
    if (!group) throw badRequest(`Account group ${ACC.MONEY_GROUP} (Cash and bank) is missing from the chart of accounts.`);
    if (await tx.account.findFirst({ where: { ...MONEY_ACCOUNTS, name: { equals: input.name, mode: "insensitive" } } })) throw badRequest("An account with this name already exists.");
    const used = new Set((await tx.account.findMany({ where: { code: { startsWith: "11" } }, select: { code: true } })).map((a) => a.code));
    // 1140, 1150, … then the numbers in between.
    const code = [...Array.from({ length: 6 }, (_, i) => 1140 + i * 10), ...Array.from({ length: 99 }, (_, i) => 1101 + i)].map(String).find((c) => !used.has(c));
    if (!code) throw badRequest("All account codes under Cash and bank are used.");
    const account = await tx.account.create({ data: { code, name: input.name, accountNo: input.accountNo, type: "ASSET", parentId: group.id, allowOverdraft: input.allowOverdraft } });
    if (input.opening) await openingTx(tx, account, input, actor);
    return account;
  });
}

export const moneyAccountUpdateSchema = z.object({ name: requiredText("Account name"), accountNo: optionalText, isActive: z.boolean(), allowOverdraft: z.boolean().optional() });

/** A new name or number, or closing an empty account: it can then no longer be chosen. */
export function updateMoneyAccount(id: string, input: z.infer<typeof moneyAccountUpdateSchema>) {
  return transaction(async (tx) => {
    const account = await tx.account.findFirst({ where: { ...MONEY_ACCOUNTS, id }, select: { id: true } });
    if (!account) throw notFound("Account");
    if (await tx.account.findFirst({ where: { ...MONEY_ACCOUNTS, id: { not: id }, name: { equals: input.name, mode: "insensitive" } } })) throw badRequest("An account with this name already exists.");
    const left = (await moneyBalances(undefined, tx)).get(id) ?? 0;
    if (!input.isActive && left) throw badRequest(`There is still ${formatMoney(left)} in this account. Transfer it first, then close the account.`);
    return tx.account.update({ where: { id }, data: input });
  });
}

export const openingSchema = z.object({ accountId: uuid, opening: balance, date: dateField, companyId: optionalUuid });

/** What was in the account when the software was started. Setting it again replaces the earlier one. */
export function setOpeningBalance(input: z.infer<typeof openingSchema>, actor: Actor) {
  return transaction(async (tx) => {
    const account = await moneyAccount(tx, input.accountId, "CASH");
    await openingTx(tx, account, input, actor);
    return account;
  });
}

async function openingTx(tx: Tx, account: { id: string; code: string; name: string }, input: { opening: number; date: Date; companyId: string | null }, actor: Actor) {
  await tx.$queryRaw`SELECT "id" FROM "Account" WHERE "id" = ${account.id} FOR UPDATE`;
  const earlier = await tx.journalEntry.findMany({ where: { sourceType: "OPENING_BALANCE", sourceId: { startsWith: account.id } }, orderBy: { createdAt: "asc" }, select: { sourceId: true, date: true } });
  const last = earlier.at(-1);
  if (last) await reverse(tx, "OPENING_BALANCE", last.sourceId!, last.date, actor.id);
  await post(tx, {
    date: input.date,
    business: "CORPORATE_GIFTS",
    companyId: await companyIdFor(input.companyId, tx),
    memo: `Opening balance of ${account.name}`,
    sourceType: "OPENING_BALANCE",
    sourceId: earlier.length ? `${account.id}:v${earlier.length + 1}` : account.id,
    sourceNo: "Opening",
    createdBy: actor.id,
    lines: [
      { account: account.code, debit: input.opening },
      { account: ACC.CAPITAL, credit: input.opening },
    ],
  });
}

export const transferSchema = z
  .object({ fromId: uuid, toId: uuid, date: dateField, amount: z.coerce.number().positive("Enter the amount"), reference: optionalText, companyId: optionalUuid })
  .refine((t) => t.fromId !== t.toId, { message: "Choose two different accounts", path: ["toId"] });

/** Moves money between two own accounts; no income and no cost. */
export function transferMoney(input: z.infer<typeof transferSchema>, actor: Actor) {
  return transaction(async (tx) => {
    const from = await moneyAccount(tx, input.fromId, "CASH");
    const to = await moneyAccount(tx, input.toId, "CASH");
    const no = await nextDocNo(tx, DOC.TRANSFER, input.date);
    return post(tx, {
      date: input.date,
      business: "CORPORATE_GIFTS",
      companyId: await companyIdFor(input.companyId, tx),
      memo: `${from.name} → ${to.name}${input.reference ? ` (${input.reference})` : ""}`,
      sourceType: "MONEY_TRANSFER",
      sourceId: randomUUID(),
      sourceNo: no,
      createdBy: actor.id,
      lines: [
        { account: to.code, debit: input.amount },
        { account: from.code, credit: input.amount },
      ],
    });
  });
}
