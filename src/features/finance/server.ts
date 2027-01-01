import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Business } from "@/generated/prisma/client";
import { COMPANY_NAME, COMPANY_PRINT, companyIdFor } from "@/features/masters/companies";
import { notify } from "@/features/notifications/server";
import { ACC, MONEY_ACCOUNTS, moneyAccount, post, reverse, versionedId } from "@/lib/accounting";
import { badRequest, notFound } from "@/lib/api/errors";
import { recordApproval } from "@/lib/approvals";
import type { Actor } from "@/lib/auth/actor";
import { BUSINESSES } from "@/lib/business";
import { DOC, nextDocNo } from "@/lib/doc-no";
import { formatMoney, num, round2, round4 } from "@/lib/money";
import { db, transaction, type Tx } from "@/lib/prisma/client";
import { ORDER_PO, ORDER_POS } from "@/lib/po-numbers";
import { stockIn } from "@/lib/stock";
import { dateField, optionalText, optionalUuid, requiredText, uuid } from "@/lib/validation";

const today = () => new Date(new Date().toISOString().slice(0, 10));

// ─── Invoices ────────────────────────────────────────────────────────────────

/** Paid = receipts applied + credit notes. Status follows the open amount. */
export async function refreshInvoice(tx: Tx, invoiceId: string) {
  const inv = await tx.giftInvoice.findUnique({ where: { id: invoiceId }, include: { allocations: { select: { amount: true } }, creditNotes: { select: { total: true } } } });
  if (!inv || inv.status === "CANCELLED") return;
  const settled = inv.allocations.reduce((t, a) => t + num(a.amount), 0) + inv.creditNotes.reduce((t, c) => t + num(c.total), 0);
  const open = round2(num(inv.total) - settled);
  const status = open <= 0.009 ? "PAID" : settled > 0 ? "PARTIALLY_PAID" : "UNPAID";
  if (status !== inv.status) await tx.giftInvoice.update({ where: { id: invoiceId }, data: { status } });
}

/** What is left of a receipt: neither on an invoice nor given back to the customer. */
export const unusedOf = (r: { amount: unknown; allocations: { amount: unknown }[]; refunds: { amount: unknown }[] }) =>
  round2(num(r.amount) - r.allocations.reduce((t, a) => t + num(a.amount), 0) - r.refunds.reduce((t, a) => t + num(a.amount), 0));
/** Refunds that count, with a receipt. */
export const LIVE_REFUNDS = { where: { cancelledAt: null }, select: { amount: true } } as const;

function openAmount(inv: { total: unknown; status: string; allocations: { amount: unknown }[]; creditNotes: { total: unknown }[] }) {
  if (inv.status === "CANCELLED") return 0;
  return round2(num(inv.total) - inv.allocations.reduce((t, a) => t + num(a.amount), 0) - inv.creditNotes.reduce((t, c) => t + num(c.total), 0));
}

export async function listInvoices() {
  const rows = await db().giftInvoice.findMany({
    orderBy: { createdAt: "desc" },
    include: { customer: { select: { id: true, name: true } }, company: COMPANY_NAME, order: ORDER_POS, allocations: { select: { amount: true } }, creditNotes: { select: { total: true } } },
  });
  return rows.map(({ allocations, creditNotes, ...inv }) => ({
    ...inv,
    paid: round2(allocations.reduce((t, a) => t + num(a.amount), 0)),
    credited: round2(creditNotes.reduce((t, c) => t + num(c.total), 0)),
    outstanding: openAmount({ ...inv, allocations, creditNotes }),
  }));
}

/** What an invoice changed: its ledger entry, how far the order is billed, and what the customer owes now. */
async function invoiceImpact(inv: { id: string; orderId: string; customerId: string }) {
  const [entry, order, open] = await Promise.all([
    db().journalEntry.findUnique({ where: { sourceType_sourceId: { sourceType: "GIFT_INVOICE", sourceId: inv.id } }, select: { id: true, no: true, lines: { select: { id: true, debit: true, credit: true, account: { select: { code: true, name: true } } } } } }),
    db().giftOrder.findUniqueOrThrow({ where: { id: inv.orderId }, select: { discount: true, vatPct: true, items: { select: { qty: true, unitPrice: true } }, invoices: { where: { status: { not: "CANCELLED" } }, select: { total: true } } } }),
    db().giftInvoice.findMany({ where: { customerId: inv.customerId, status: { in: ["UNPAID", "PARTIALLY_PAID"] } }, include: { allocations: { select: { amount: true } }, creditNotes: { select: { total: true } } } }),
  ]);
  const net = round2(order.items.reduce((t, i) => t + num(i.qty) * num(i.unitPrice), 0) - num(order.discount));
  const orderTotal = round2(net + round2((net * num(order.vatPct)) / 100));
  const invoiced = round2(order.invoices.reduce((t, i) => t + num(i.total), 0));
  return { entry, orderTotal, invoiced, toInvoice: Math.max(0, round2(orderTotal - invoiced)), customerDue: round2(open.reduce((t, i) => t + openAmount(i), 0)) };
}

export async function getInvoice(id: string) {
  const inv = await db().giftInvoice.findUnique({
    where: { id },
    include: {
      customer: true,
      company: COMPANY_PRINT,
      order: { select: { id: true, no: true, customerPoNo: true, customerPoDate: true, paymentTerms: true, billSubmissionDate: true, creditDays: true, deliveries: { orderBy: { date: "asc" }, select: { no: true, date: true } } } },
      items: { include: { orderItem: { select: { lineNo: true, product: { select: { unit: true } } } } } },
      allocations: { orderBy: { date: "asc" }, include: { receipt: { select: { id: true, no: true, method: true, reference: true } } } },
      creditNotes: { orderBy: { date: "asc" }, select: { id: true, no: true, date: true, total: true, reason: true } },
    },
  });
  if (!inv) throw notFound("Invoice");
  const [approvals, impact, advances] = await Promise.all([
    db().approvalEvent.findMany({ where: { entityType: "GIFT_INVOICE", entityId: id }, orderBy: { at: "asc" } }),
    invoiceImpact(inv),
    advancesUsed(db(), inv.allocations.map((a) => a.id)),
  ]);
  const paid = round2(inv.allocations.reduce((t, a) => t + num(a.amount), 0));
  const cancellable = inv.status !== "CANCELLED" && inv.creditNotes.length === 0 && advances === inv.allocations.length;
  return { ...inv, impact, cancellable, paid, credited: round2(inv.creditNotes.reduce((t, c) => t + num(c.total), 0)), outstanding: openAmount(inv), approvals };
}

/** Advances used on an invoice have their own posting; money received against the invoice itself does not. */
async function advancesUsed(client: Tx, allocationIds: string[]) {
  return client.journalEntry.count({ where: { sourceType: "RECEIPT_ALLOCATION", sourceId: { in: allocationIds } } });
}

/**
 * Invoice cancellation is an approval right; it is reversed in the ledger, never deleted. An
 * advance used on it is held for the customer again.
 */
export function cancelInvoice(id: string, reason: string, actor: Actor) {
  return transaction(async (tx) => {
    const inv = await tx.giftInvoice.findUnique({ where: { id }, include: { allocations: { select: { id: true } }, _count: { select: { creditNotes: true } } } });
    if (!inv) throw notFound("Invoice");
    if (inv.status === "CANCELLED") throw badRequest("This invoice is already cancelled.");
    const allocationIds = inv.allocations.map((a) => a.id);
    if (inv._count.creditNotes > 0 || (await advancesUsed(tx, allocationIds)) < allocationIds.length) throw badRequest("Payments or credit notes are recorded against this invoice; issue a credit note instead.");
    for (const allocationId of allocationIds) await reverse(tx, "RECEIPT_ALLOCATION", allocationId, today(), actor.id);
    await tx.receiptAllocation.deleteMany({ where: { id: { in: allocationIds } } });
    await reverse(tx, "GIFT_INVOICE", id, today(), actor.id);
    await recordApproval(tx, actor, { entityType: "GIFT_INVOICE", entityId: id, action: "Cancel invoice", decision: "APPROVED", reason });
    return tx.giftInvoice.update({ where: { id }, data: { status: "CANCELLED", cancelReason: reason } });
  });
}

// ─── Customer receipts and advances ──────────────────────────────────────────

export const PAYMENT_METHODS = ["CASH", "BANK", "MOBILE_BANKING", "CHEQUE"] as const;

const keptAmount = z.coerce.number({ error: "Enter a number" }).min(0, "Cannot be negative").default(0);

export const receiptSchema = z.object({
  customerId: uuid,
  /** Our company that received it. Left out: that of the invoices or the order, else the main one. */
  companyId: optionalUuid,
  date: dateField,
  /** All that is settled: the money received plus the tax the customer kept back. */
  amount: z.coerce.number().positive("Enter the amount"),
  vatKept: keptAmount,
  aitKept: keptAmount,
  vatCertNo: optionalText.optional(),
  aitCertNo: optionalText.optional(),
  method: z.enum(PAYMENT_METHODS),
  /** Account the money came into. Left out: the usual one of the method. */
  accountId: optionalUuid,
  reference: optionalText,
  notes: optionalText,
  /** Advance for this sales order. */
  giftOrderId: optionalUuid,
  allocations: z.array(z.object({ invoiceId: uuid, amount: z.coerce.number().min(0) })).default([]),
});

/** The tax kept back is a part of the amount; the rest is the money that arrived. */
export function moneyOf(r: { amount: unknown; vatKept: unknown; aitKept: unknown }) {
  const money = round2(num(r.amount) - num(r.vatKept) - num(r.aitKept));
  if (money < 0) throw badRequest("The VAT and AIT kept back are more than the whole amount.");
  return money;
}

async function checkAllocation(tx: Tx, customerId: string, invoiceId: string, amount: number) {
  const inv = await tx.giftInvoice.findUnique({ where: { id: invoiceId }, include: { allocations: { select: { amount: true } }, creditNotes: { select: { total: true } } } });
  if (!inv || inv.customerId !== customerId) throw badRequest("An invoice does not belong to this customer.");
  const open = openAmount(inv);
  if (amount > open + 0.009) throw badRequest(`Invoice ${inv.no} has only ${open.toFixed(2)} open.`);
  return inv;
}

/**
 * Money from a customer, applied to one or more invoices. Whatever is not applied is a
 * customer advance (liability) until it is applied: Dr Cash/Bank, Dr VAT / AIT kept back;
 * Cr Receivable (applied), Cr Customer advances (rest).
 */
export function createReceipt(input: z.infer<typeof receiptSchema>, actor: Actor) {
  return transaction(async (tx) => {
    moneyOf(input);
    const allocations = input.allocations.filter((a) => a.amount > 0);
    const applied = round2(allocations.reduce((t, a) => t + a.amount, 0));
    if (applied > input.amount + 0.009) throw badRequest("More is applied to invoices than was received.");
    if (new Set(allocations.map((a) => a.invoiceId)).size !== allocations.length) throw badRequest("An invoice appears twice.");
    // One receipt is from one of our companies, so everything it pays belongs to that company.
    const companies = new Set<string>();
    for (const a of allocations) companies.add((await checkAllocation(tx, input.customerId, a.invoiceId, a.amount)).companyId);

    if (input.giftOrderId) {
      const order = await tx.giftOrder.findUnique({ where: { id: input.giftOrderId }, select: { customerId: true, status: true, companyId: true } });
      if (!order || order.customerId !== input.customerId) throw badRequest("This sales order does not belong to the customer.");
      if (order.status === "CANCELLED") throw badRequest("This order is cancelled.");
      companies.add(order.companyId);
    }
    const companyId = input.companyId ?? [...companies][0] ?? (await companyIdFor(null, tx));
    if (!companies.size) await companyIdFor(companyId, tx);
    if ([...companies].some((c) => c !== companyId)) throw badRequest("These invoices belong to different companies of ours. Record one receipt for each company.");

    const no = await nextDocNo(tx, DOC.RECEIPT, input.date);
    const { allocations: _a, ...data } = input;
    const account = await moneyAccount(tx, input.accountId, input.method);
    const receipt = await tx.customerReceipt.create({
      data: { ...data, companyId, accountId: account.id, no, business: "CORPORATE_GIFTS", createdBy: actor.id, allocations: { create: allocations.map((a) => ({ ...a, date: input.date, createdBy: actor.id })) } },
    });
    const advance = round2(input.amount - applied);
    await postReceipt(tx, receipt, account.code, applied, actor);
    for (const a of allocations) await refreshInvoice(tx, a.invoiceId);
    // An advance for an order that is already billed pays its open invoices.
    if (input.giftOrderId && advance > 0) {
      await applyOrderAdvances(tx, input.giftOrderId, input.date, actor);
      const order = await tx.giftOrder.findUniqueOrThrow({ where: { id: input.giftOrderId }, select: { id: true, no: true, ownerId: true, customer: { select: { name: true } } } });
      await notify(tx, actor, { users: [order.ownerId] }, { type: "PAYMENT", title: `${order.customer.name} paid BDT ${formatMoney(advance)} in advance`, body: `Receipt ${no} for order ${order.no}`, href: `/gifts/orders/${order.id}` });
    }
    const paid = await tx.giftInvoice.findMany({ where: { id: { in: allocations.map((a) => a.invoiceId) } }, select: { id: true, no: true, customer: { select: { name: true } }, order: { select: { id: true, ownerId: true } } } });
    for (const inv of paid) {
      const amount = allocations.find((a) => a.invoiceId === inv.id)!.amount;
      await notify(tx, actor, { users: [inv.order.ownerId] }, { type: "PAYMENT", title: `${inv.customer.name} paid BDT ${formatMoney(amount)}`, body: `Receipt ${no} on invoice ${inv.no}`, href: `/gifts/orders/${inv.order.id}` });
    }
    return receipt;
  });
}

/** Dr cash/bank account, Dr VAT and AIT kept back; Cr Receivable (applied at once), Cr Customer advances (the rest). */
export function postReceipt(tx: Tx, receipt: { id: string; no: string; version: number; date: Date; business: Business; companyId: string; customerId: string; amount: unknown; vatKept: unknown; aitKept: unknown }, accountCode: string, applied: number, actor: Actor) {
  const advance = round2(num(receipt.amount) - applied);
  const party = { partyType: "CUSTOMER" as const, partyId: receipt.customerId };
  return post(tx, {
    date: receipt.date,
    business: receipt.business,
    companyId: receipt.companyId,
    memo: `Receipt ${receipt.no}${receipt.version > 1 ? ` corrected (${receipt.version - 1})` : ""}${advance > 0 ? ` (advance ${advance.toFixed(2)})` : ""}`,
    sourceType: "CUSTOMER_RECEIPT",
    sourceId: versionedId(receipt),
    sourceNo: receipt.no,
    createdBy: actor.id,
    lines: [
      { account: accountCode, debit: moneyOf(receipt) },
      { account: ACC.VAT_KEPT, debit: num(receipt.vatKept), ...party },
      { account: ACC.AIT_KEPT, debit: num(receipt.aitKept), ...party },
      { account: ACC.RECEIVABLE, credit: applied, ...party },
      { account: ACC.CUSTOMER_ADVANCES, credit: advance, ...party },
    ],
  });
}

export const applyAdvanceSchema = z.object({ receiptId: uuid, invoiceId: uuid, amount: z.coerce.number().positive(), date: dateField });

/** Applies an advance to an invoice: Dr Customer advances, Cr Receivable. */
export function applyAdvance(input: z.infer<typeof applyAdvanceSchema>, actor: Actor) {
  return transaction((tx) => applyAdvanceTx(tx, input, actor));
}

/** Uses the advances received for an order on its open invoices, oldest first. */
export async function applyOrderAdvances(tx: Tx, orderId: string, date: Date, actor: Actor) {
  const receipts = await tx.customerReceipt.findMany({ where: { giftOrderId: orderId }, orderBy: [{ date: "asc" }, { no: "asc" }], include: { allocations: { select: { amount: true } }, refunds: LIVE_REFUNDS } });
  const invoices = await tx.giftInvoice.findMany({ where: { orderId, status: { in: ["UNPAID", "PARTIALLY_PAID"] } }, orderBy: [{ date: "asc" }, { no: "asc" }], include: { allocations: { select: { amount: true } }, creditNotes: { select: { total: true } } } });
  const open = invoices.map((i) => ({ id: i.id, left: openAmount(i) }));
  for (const receipt of receipts) {
    let free = unusedOf(receipt);
    for (const inv of open) {
      const amount = round2(Math.min(free, inv.left));
      if (amount <= 0) continue;
      await applyAdvanceTx(tx, { receiptId: receipt.id, invoiceId: inv.id, amount, date: receipt.date > date ? receipt.date : date }, actor);
      free = round2(free - amount);
      inv.left = round2(inv.left - amount);
    }
  }
}

export async function applyAdvanceTx(tx: Tx, input: z.infer<typeof applyAdvanceSchema>, actor: Actor) {
  // Two people using the same advance are handled one after the other.
  await tx.$queryRaw`SELECT "id" FROM "CustomerReceipt" WHERE "id" = ${input.receiptId} FOR UPDATE`;
  const receipt = await tx.customerReceipt.findUnique({ where: { id: input.receiptId }, include: { allocations: { select: { amount: true } }, refunds: LIVE_REFUNDS } });
  if (!receipt) throw notFound("Receipt");
  const unapplied = unusedOf(receipt);
  if (input.amount > unapplied + 0.009) throw badRequest(`Only ${unapplied.toFixed(2)} of this receipt is unapplied.`);
  const invoice = await checkAllocation(tx, receipt.customerId, input.invoiceId, input.amount);
  if (invoice.companyId !== receipt.companyId) throw badRequest(`Receipt ${receipt.no} and invoice ${invoice.no} belong to different companies of ours.`);
  const allocation = await tx.receiptAllocation.create({ data: { receiptId: receipt.id, invoiceId: input.invoiceId, amount: input.amount, date: input.date, createdBy: actor.id } });
  await post(tx, {
    date: input.date,
    business: receipt.business,
    companyId: receipt.companyId,
    memo: `Advance from ${receipt.no} applied`,
    sourceType: "RECEIPT_ALLOCATION",
    sourceId: allocation.id,
    sourceNo: receipt.no,
    createdBy: actor.id,
    lines: [
      { account: ACC.CUSTOMER_ADVANCES, debit: input.amount, partyType: "CUSTOMER", partyId: receipt.customerId },
      { account: ACC.RECEIVABLE, credit: input.amount, partyType: "CUSTOMER", partyId: receipt.customerId },
    ],
  });
  await refreshInvoice(tx, input.invoiceId);
  return allocation;
}

export async function listReceipts(business?: Business) {
  const rows = await db().customerReceipt.findMany({
    where: { business },
    orderBy: { createdAt: "desc" },
    include: { customer: { select: { id: true, name: true } }, company: COMPANY_NAME, account: { select: { id: true, code: true, name: true } }, giftOrder: ORDER_PO, allocations: { select: { amount: true, invoice: { select: { id: true, no: true, order: ORDER_PO } } } }, refunds: LIVE_REFUNDS },
  });
  return rows.map(({ allocations, refunds, ...r }) => {
    const applied = round2(allocations.reduce((t, a) => t + num(a.amount), 0));
    return { ...r, applied, refunded: round2(refunds.reduce((t, a) => t + num(a.amount), 0)), unapplied: unusedOf({ ...r, allocations, refunds }), invoices: [...new Map(allocations.map((a) => [a.invoice.id, a.invoice])).values()] };
  });
}

/** One receipt with what it was applied to (money receipt). */
export async function getReceipt(id: string) {
  const receipt = await db().customerReceipt.findUnique({
    where: { id },
    include: {
      customer: { select: { id: true, name: true, billingAddress: true, phone: true } },
      company: COMPANY_PRINT,
      account: { select: { id: true, code: true, name: true } },
      giftOrder: { select: { id: true, no: true } },
      allocations: { orderBy: { date: "asc" }, select: { id: true, date: true, amount: true, invoice: { select: { id: true, no: true, total: true, order: { select: { no: true, customerPoNo: true } } } } } },
      refunds: { where: { cancelledAt: null }, orderBy: { date: "asc" }, select: { id: true, no: true, date: true, amount: true, reason: true, account: { select: { name: true } } } },
    },
  });
  if (!receipt) throw notFound("Receipt");
  const applied = round2(receipt.allocations.reduce((t, a) => t + num(a.amount), 0));
  return { ...receipt, money: moneyOf(receipt), applied, unapplied: unusedOf(receipt) };
}

/** Open invoices and unapplied advances of a customer, for the receipt form. */
export async function customerOpenItems(customerId: string) {
  const [invoices, receipts] = await Promise.all([
    db().giftInvoice.findMany({
      where: { customerId, status: { in: ["UNPAID", "PARTIALLY_PAID"] } },
      orderBy: { date: "asc" },
      include: { company: COMPANY_NAME, allocations: { select: { amount: true } }, creditNotes: { select: { total: true } } },
    }),
    db().customerReceipt.findMany({ where: { customerId }, orderBy: { date: "asc" }, include: { company: COMPANY_NAME, allocations: { select: { amount: true } }, refunds: LIVE_REFUNDS } }),
  ]);
  return {
    invoices: invoices.map((i) => ({ id: i.id, no: i.no, company: i.company, date: i.date, dueDate: i.dueDate, total: num(i.total), outstanding: openAmount(i) })),
    advances: receipts
      .map((r) => ({ id: r.id, no: r.no, company: r.company, date: r.date, unapplied: unusedOf(r) }))
      .filter((r) => r.unapplied > 0.009),
  };
}

// ─── Credit notes (authorized) ───────────────────────────────────────────────

export const creditNoteSchema = z.object({
  invoiceId: uuid,
  date: dateField,
  reason: requiredText("Reason"),
  warehouseId: optionalUuid,
  items: z.array(z.object({ orderItemId: uuid, qty: z.coerce.number().min(0), returnQty: z.coerce.number().min(0).default(0) })).min(1),
});

/**
 * Credits part of an invoice (price adjustment or goods returned). Returned goods come back
 * into stock at their delivered cost. Dr Sales returns + VAT payable, Cr Receivable; for
 * returns also Dr Inventory, Cr Cost of goods sold. What the customer already paid of it is held
 * as an advance again: it can be used on another invoice or refunded.
 */
export function createCreditNote(input: z.infer<typeof creditNoteSchema>, actor: Actor) {
  return transaction(async (tx) => {
    const inv = await tx.giftInvoice.findUnique({
      where: { id: input.invoiceId },
      include: {
        items: true,
        allocations: { orderBy: [{ date: "desc" }, { createdAt: "desc" }], select: { amount: true, receiptId: true } },
        creditNotes: { select: { total: true, items: { select: { orderItemId: true, qty: true } } } },
        order: { select: { no: true, items: { select: { id: true, productId: true, description: true, deliveryItems: { select: { qty: true, unitCost: true } }, creditNoteItems: { select: { returnedQty: true } } } } } },
      },
    });
    if (!inv) throw notFound("Invoice");
    if (inv.status === "CANCELLED") throw badRequest("This invoice is cancelled.");
    const lines = input.items.filter((l) => l.qty > 0);
    if (lines.length === 0) throw badRequest("Enter the quantity to credit.");
    const discountFactor = num(inv.subtotal) > 0 ? 1 - num(inv.discount) / num(inv.subtotal) : 1;
    const rows = lines.map((line) => {
      const billed = inv.items.filter((i) => i.orderItemId === line.orderItemId);
      if (billed.length === 0) throw badRequest("A line was not billed on this invoice.");
      const billedQty = billed.reduce((t, i) => t + num(i.qty), 0);
      const credited = inv.creditNotes.flatMap((c) => c.items).filter((c) => c.orderItemId === line.orderItemId).reduce((t, c) => t + num(c.qty), 0);
      if (line.qty > billedQty - credited + 1e-9) throw badRequest(`Only ${round4(billedQty - credited)} of "${billed[0].description}" can still be credited.`);
      if (line.returnQty > line.qty + 1e-9) throw badRequest("Returned quantity cannot be more than the credited quantity.");
      const orderItem = inv.order.items.find((i) => i.id === line.orderItemId)!;
      const deliveredQty = orderItem.deliveryItems.reduce((t, d) => t + num(d.qty), 0);
      const returned = orderItem.creditNoteItems.reduce((t, c) => t + num(c.returnedQty), 0);
      if (line.returnQty > deliveredQty - returned + 1e-9) throw badRequest(`Only ${round4(deliveredQty - returned)} of "${orderItem.description}" was delivered and not yet returned.`);
      const unitCost = deliveredQty > 0 ? round4(orderItem.deliveryItems.reduce((t, d) => t + num(d.qty) * num(d.unitCost), 0) / deliveredQty) : 0;
      const unitPrice = num(billed[0].unitPrice);
      return { orderItem, orderItemId: line.orderItemId, qty: line.qty, unitPrice, amount: round2(line.qty * unitPrice * discountFactor), returnedQty: line.returnQty, unitCost };
    });
    if (rows.some((r) => r.returnedQty > 0) && !input.warehouseId) throw badRequest("Choose the warehouse the goods are returned to.");
    const subtotal = round2(rows.reduce((t, r) => t + r.amount, 0));
    const vatAmount = round2((subtotal * num(inv.vatPct)) / 100);
    const total = round2(subtotal + vatAmount);
    const paidBack = round2(total - openAmount(inv));

    const no = await nextDocNo(tx, "CG-CN", input.date);
    const note = await tx.giftCreditNote.create({
      data: {
        no,
        date: input.date,
        invoiceId: inv.id,
        orderId: inv.orderId,
        customerId: inv.customerId,
        warehouseId: input.warehouseId,
        reason: input.reason,
        subtotal,
        vatAmount,
        total,
        approvedBy: actor.name,
        createdBy: actor.id,
        items: { create: rows.map(({ orderItem: _o, ...r }) => r) },
      },
    });
    let returnedCost = 0;
    for (const r of rows.filter((x) => x.returnedQty > 0)) {
      await stockIn(tx, { date: input.date, productId: r.orderItem.productId, warehouseId: input.warehouseId!, qty: r.returnedQty, unitCost: r.unitCost, business: "CORPORATE_GIFTS", sourceType: "GIFT_CREDIT_NOTE", sourceId: note.id, sourceNo: no });
      returnedCost += r.returnedQty * r.unitCost;
    }
    await post(tx, {
      date: input.date,
      business: "CORPORATE_GIFTS",
      companyId: inv.companyId,
      memo: `Credit note ${no} on ${inv.no}: ${input.reason}`,
      sourceType: "GIFT_CREDIT_NOTE",
      sourceId: note.id,
      sourceNo: no,
      createdBy: actor.id,
      lines: [
        { account: ACC.SALES_RETURNS, debit: subtotal },
        { account: ACC.VAT_PAYABLE, debit: vatAmount },
        { account: ACC.RECEIVABLE, credit: total, partyType: "CUSTOMER", partyId: inv.customerId },
        { account: ACC.INVENTORY, debit: round2(returnedCost) },
        { account: ACC.COGS, credit: round2(returnedCost) },
      ],
    });
    await recordApproval(tx, actor, { entityType: "GIFT_INVOICE", entityId: inv.id, action: `Credit note ${no}`, decision: "APPROVED", reason: input.reason });
    if (paidBack > 0) await freePaid(tx, inv, paidBack, { date: input.date, no }, actor);
    await refreshInvoice(tx, inv.id);
    return note;
  });
}

/** Takes a paid part off an invoice, the latest payment first: Dr Receivable, Cr Customer advances. */
async function freePaid(tx: Tx, inv: { id: string; allocations: { amount: unknown; receiptId: string }[] }, amount: number, note: { date: Date; no: string }, actor: Actor) {
  const paid = new Map<string, number>();
  for (const a of inv.allocations) paid.set(a.receiptId, round2((paid.get(a.receiptId) ?? 0) + num(a.amount)));
  let left = amount;
  for (const [receiptId, used] of paid) {
    const part = round2(Math.min(left, used));
    if (part <= 0) continue;
    left = round2(left - part);
    const receipt = await tx.customerReceipt.findUniqueOrThrow({ where: { id: receiptId } });
    const allocation = await tx.receiptAllocation.create({ data: { receiptId, invoiceId: inv.id, amount: -part, date: note.date, createdBy: actor.id } });
    const party = { partyType: "CUSTOMER" as const, partyId: receipt.customerId };
    await post(tx, {
      date: note.date,
      business: receipt.business,
      companyId: receipt.companyId,
      memo: `Paid part of credit note ${note.no} held as advance on ${receipt.no}`,
      sourceType: "RECEIPT_ALLOCATION",
      sourceId: allocation.id,
      sourceNo: receipt.no,
      createdBy: actor.id,
      lines: [
        { account: ACC.RECEIVABLE, debit: part, ...party },
        { account: ACC.CUSTOMER_ADVANCES, credit: part, ...party },
      ],
    });
  }
}

// ─── Refunds ─────────────────────────────────────────────────────────────────

export const refundSchema = z.object({
  receiptId: uuid,
  date: dateField,
  amount: z.coerce.number().positive("Enter the amount"),
  method: z.enum(PAYMENT_METHODS),
  accountId: optionalUuid,
  reference: optionalText,
  reason: requiredText("Reason"),
});

/** Gives an unused advance back to the customer: Dr Customer advances, Cr the account it is paid from. */
export function createRefund(input: z.infer<typeof refundSchema>, actor: Actor) {
  return transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "CustomerReceipt" WHERE "id" = ${input.receiptId} FOR UPDATE`;
    const receipt = await tx.customerReceipt.findUnique({ where: { id: input.receiptId }, include: { allocations: { select: { amount: true } }, refunds: LIVE_REFUNDS } });
    if (!receipt) throw notFound("Receipt");
    const free = unusedOf(receipt);
    if (input.amount > free + 0.009) throw badRequest(`Only ${free.toFixed(2)} of receipt ${receipt.no} is unused. For a paid invoice, issue a credit note first.`);
    const account = await moneyAccount(tx, input.accountId, input.method);
    const no = await nextDocNo(tx, DOC.REFUND, input.date);
    const refund = await tx.customerRefund.create({ data: { ...input, accountId: account.id, no, customerId: receipt.customerId, companyId: receipt.companyId, createdBy: actor.id } });
    await post(tx, {
      date: input.date,
      business: receipt.business,
      companyId: receipt.companyId,
      memo: `Refund ${no} of ${receipt.no}: ${input.reason}`,
      sourceType: "CUSTOMER_REFUND",
      sourceId: refund.id,
      sourceNo: no,
      createdBy: actor.id,
      lines: [
        { account: ACC.CUSTOMER_ADVANCES, debit: input.amount, partyType: "CUSTOMER", partyId: receipt.customerId },
        { account: account.code, credit: input.amount },
      ],
    });
    await recordApproval(tx, actor, { entityType: "CUSTOMER_RECEIPT", entityId: receipt.id, action: `Refund ${no}`, decision: "APPROVED", reason: input.reason });
    return refund;
  });
}

/** A refund that was not paid after all: the advance is held for the customer again. */
export function cancelRefund(id: string, reason: string, actor: Actor) {
  return transaction(async (tx) => {
    const { count } = await tx.customerRefund.updateMany({ where: { id, cancelledAt: null }, data: { cancelledAt: new Date(), cancelReason: reason } });
    const refund = await tx.customerRefund.findUnique({ where: { id } });
    if (!refund) throw notFound("Refund");
    if (!count) throw badRequest("This refund is already cancelled.");
    await reverse(tx, "CUSTOMER_REFUND", id, refund.date, actor.id);
    return refund;
  });
}

export function listRefunds() {
  return db().customerRefund.findMany({
    orderBy: { createdAt: "desc" },
    include: { customer: { select: { id: true, name: true } }, company: COMPANY_NAME, receipt: { select: { id: true, no: true } }, account: { select: { id: true, name: true } } },
  });
}

// ─── Certificates of the tax customers kept back ─────────────────────────────

/** Receipts with VAT or income tax kept back, and whether the customer gave the certificate for it. */
export async function listTaxKept() {
  const rows = await db().customerReceipt.findMany({
    where: { OR: [{ vatKept: { gt: 0 } }, { aitKept: { gt: 0 } }] },
    orderBy: [{ date: "desc" }, { no: "desc" }],
    select: { id: true, no: true, date: true, vatKept: true, aitKept: true, vatCertNo: true, aitCertNo: true, customer: { select: { id: true, name: true } }, company: COMPANY_NAME, allocations: { select: { invoice: { select: { id: true, no: true } } } } },
  });
  return rows.map(({ allocations, ...r }) => ({ ...r, invoices: [...new Map(allocations.map((a) => [a.invoice.id, a.invoice])).values()] }));
}

export const certificateSchema = z.object({ vatCertNo: optionalText, aitCertNo: optionalText });

export function saveCertificates(receiptId: string, input: z.infer<typeof certificateSchema>) {
  return db().customerReceipt.update({ where: { id: receiptId }, data: input, select: { id: true, vatCertNo: true, aitCertNo: true } });
}

export function listCreditNotes() {
  return db().giftCreditNote.findMany({ orderBy: { createdAt: "desc" }, include: { customer: { select: { id: true, name: true } }, invoice: { select: { id: true, no: true } }, order: ORDER_POS } });
}

// ─── Chart of accounts and journals ──────────────────────────────────────────

export const accountSchema = z.object({
  code: requiredText("Code"),
  name: requiredText("Name"),
  type: z.enum(["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"]),
  parentId: optionalUuid,
  isGroup: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export async function listAccounts(business?: Business) {
  const [accounts, sums] = await Promise.all([
    db().account.findMany({ orderBy: { code: "asc" } }),
    db().journalLine.groupBy({ by: ["accountId"], where: { business }, _sum: { debit: true, credit: true } }),
  ]);
  const bal = new Map(sums.map((s) => [s.accountId, round2(num(s._sum.debit) - num(s._sum.credit))]));
  return accounts.map((a) => ({ ...a, balance: bal.get(a.id) ?? 0 }));
}

export function createAccount(input: z.infer<typeof accountSchema>) {
  return db().account.create({ data: input });
}

export async function updateAccount(id: string, input: z.infer<typeof accountSchema>) {
  const account = await db().account.findUnique({ where: { id } });
  if (!account) throw notFound("Account");
  if (account.isSystem && (input.code !== account.code || input.type !== account.type || input.isGroup !== account.isGroup)) {
    throw badRequest("System accounts keep their code, type and group setting; only the name can change.");
  }
  return db().account.update({ where: { id }, data: input });
}

export async function listJournals(filter: { from?: Date; to?: Date; business?: Business }) {
  const rows = await db().journalEntry.findMany({
    where: { business: filter.business, date: { gte: filter.from, lte: filter.to } },
    orderBy: [{ date: "desc" }, { no: "desc" }],
    take: 1000,
    include: { lines: { select: { debit: true } } },
  });
  return rows.map(({ lines, ...e }) => ({ ...e, amount: round2(lines.reduce((t, l) => t + num(l.debit), 0)) }));
}

export async function getJournal(id: string) {
  const entry = await db().journalEntry.findUnique({ where: { id }, include: { lines: { include: { account: { select: { code: true, name: true } } } } } });
  if (!entry) throw notFound("Journal entry");
  return entry;
}

export const manualJournalSchema = z.object({
  date: dateField,
  business: z.enum(["CORPORATE_GIFTS", "INDENTING", "TRANSPORT", "CNF", "ONLINE", "EXPORT", "TENDER"]),
  companyId: optionalUuid,
  memo: requiredText("Narration"),
  lines: z
    .array(z.object({ account: requiredText("Account"), debit: z.coerce.number().min(0).default(0), credit: z.coerce.number().min(0).default(0), memo: optionalText }))
    .min(2, "A journal needs at least two lines"),
});

/** Manual journal voucher (opening balances, corrections). Posted immediately; never edited. */
export function createManualJournal(input: z.infer<typeof manualJournalSchema>, actor: Actor) {
  return transaction(async (tx) =>
    post(tx, {
      date: input.date,
      business: input.business as Business,
      companyId: await companyIdFor(input.companyId, tx),
      memo: input.memo,
      sourceType: "MANUAL",
      sourceId: randomUUID(),
      sourceNo: "Manual",
      createdBy: actor.id,
      lines: input.lines.map((l) => ({ account: l.account, debit: l.debit, credit: l.credit, memo: l.memo ?? undefined })),
    }),
  );
}

// ─── Reports ─────────────────────────────────────────────────────────────────

export interface Period {
  from: Date;
  to: Date;
  business?: Business;
  /** One of our companies; null = what is common to all of them; left out = everything. */
  companyId?: string | null;
}

/** Opening, period debit/credit and closing for every account. */
export async function trialBalance({ from, to, business, companyId }: Period) {
  const accounts = await db().account.findMany({ where: { isGroup: false }, orderBy: { code: "asc" } });
  const where = business ? { business } : {};
  const [opening, period] = await Promise.all([
    db().journalLine.groupBy({ by: ["accountId"], where: { ...where, entry: { companyId, date: { lt: from } } }, _sum: { debit: true, credit: true } }),
    db().journalLine.groupBy({ by: ["accountId"], where: { ...where, entry: { companyId, date: { gte: from, lte: to } } }, _sum: { debit: true, credit: true } }),
  ]);
  const o = new Map(opening.map((s) => [s.accountId, num(s._sum.debit) - num(s._sum.credit)]));
  const p = new Map(period.map((s) => [s.accountId, s._sum]));
  return accounts
    .map((a) => {
      const open = round2(o.get(a.id) ?? 0);
      const debit = round2(num(p.get(a.id)?.debit));
      const credit = round2(num(p.get(a.id)?.credit));
      return { id: a.id, code: a.code, name: a.name, type: a.type, opening: open, debit, credit, closing: round2(open + debit - credit) };
    })
    .filter((r) => r.opening || r.debit || r.credit);
}

/** Profit and loss with one column per business (profit centre) and a consolidated total. */
export async function profitAndLoss({ from, to, companyId }: Period) {
  const sums = await db().journalLine.groupBy({
    by: ["accountId", "business"],
    where: { entry: { companyId, date: { gte: from, lte: to } }, account: { type: { in: ["INCOME", "EXPENSE"] } } },
    _sum: { debit: true, credit: true },
  });
  const accounts = await db().account.findMany({ where: { type: { in: ["INCOME", "EXPENSE"] }, isGroup: false }, orderBy: { code: "asc" } });
  const rows = accounts.map((a) => {
    const by: Record<string, number> = {};
    for (const s of sums.filter((x) => x.accountId === a.id)) {
      const amount = a.type === "INCOME" ? num(s._sum.credit) - num(s._sum.debit) : num(s._sum.debit) - num(s._sum.credit);
      by[s.business ?? "UNASSIGNED"] = round2((by[s.business ?? "UNASSIGNED"] ?? 0) + amount);
    }
    return { id: a.id, code: a.code, name: a.name, type: a.type, byBusiness: by, total: round2(Object.values(by).reduce((t, v) => t + v, 0)) };
  });
  const used = BUSINESSES.map((b) => b.id).filter((b) => rows.some((r) => r.byBusiness[b]));
  const totalFor = (type: "INCOME" | "EXPENSE", b?: string) => round2(rows.filter((r) => r.type === type).reduce((t, r) => t + (b ? (r.byBusiness[b] ?? 0) : r.total), 0));
  const columns = (used.length ? used : (["CORPORATE_GIFTS"] as Business[])) as string[];
  return {
    columns,
    income: rows.filter((r) => r.type === "INCOME" && r.total !== 0),
    expense: rows.filter((r) => r.type === "EXPENSE" && r.total !== 0),
    totals: Object.fromEntries(
      [...columns, "TOTAL"].map((b) => {
        const key = b === "TOTAL" ? undefined : b;
        const income = totalFor("INCOME", key);
        const expense = totalFor("EXPENSE", key);
        return [b, { income, expense, net: round2(income - expense) }];
      }),
    ),
  };
}

/** Balance sheet as of a date; this year's result is shown inside equity. */
export async function balanceSheet(asOf: Date, business?: Business, companyId?: string | null) {
  const sums = await db().journalLine.groupBy({ by: ["accountId"], where: { business, entry: { companyId, date: { lte: asOf } } }, _sum: { debit: true, credit: true } });
  const accounts = await db().account.findMany({ where: { isGroup: false }, orderBy: { code: "asc" } });
  const bal = new Map(sums.map((s) => [s.accountId, num(s._sum.debit) - num(s._sum.credit)]));
  const section = (type: "ASSET" | "LIABILITY" | "EQUITY") =>
    accounts
      .filter((a) => a.type === type)
      .map((a) => ({ id: a.id, code: a.code, name: a.name, amount: round2(type === "ASSET" ? (bal.get(a.id) ?? 0) : -(bal.get(a.id) ?? 0)) }))
      .filter((r) => r.amount !== 0);
  const result = round2(-accounts.filter((a) => a.type === "INCOME" || a.type === "EXPENSE").reduce((t, a) => t + (bal.get(a.id) ?? 0), 0));
  const assets = section("ASSET");
  const liabilities = section("LIABILITY");
  const equity = [...section("EQUITY"), ...(result ? [{ id: "result", code: "", name: "Profit / loss to date", amount: result }] : [])];
  const total = (rows: { amount: number }[]) => round2(rows.reduce((t, r) => t + r.amount, 0));
  return { assets, liabilities, equity, totalAssets: total(assets), totalLiabilities: total(liabilities), totalEquity: total(equity) };
}

/** Cash flow (direct method): money in and out of cash and bank accounts, by kind of document. */
export async function cashFlow({ from, to, business, companyId }: Period) {
  const cashAccounts = await db().account.findMany({ where: MONEY_ACCOUNTS, select: { id: true } });
  const ids = cashAccounts.map((a) => a.id);
  const [opening, lines] = await Promise.all([
    db().journalLine.aggregate({ where: { business, accountId: { in: ids }, entry: { companyId, date: { lt: from } } }, _sum: { debit: true, credit: true } }),
    db().journalLine.findMany({ where: { business, accountId: { in: ids }, entry: { companyId, date: { gte: from, lte: to } } }, select: { debit: true, credit: true, entry: { select: { sourceType: true } } } }),
  ]);
  const LABELS: Record<string, string> = {
    CUSTOMER_RECEIPT: "Received from customers",
    SUPPLIER_PAYMENT: "Paid to suppliers",
    GIFT_EXPENSE: "Order expenses paid",
    GIFT_SAMPLE: "Sample costs paid",
    OFFICE_EXPENSE: "Office expenses paid",
    CUSTOMER_REFUND: "Refunded to customers",
    FIXED_ASSET: "Fixed assets bought",
    ASSET_DISPOSAL: "Fixed assets sold",
    SALARY_PAYMENT: "Salaries paid",
    SALARY_ADVANCE: "Salary advances to employees",
    OPENING_BALANCE: "Opening balances",
    MANUAL: "Other (journal vouchers)",
  };
  const by = new Map<string, number>();
  for (const l of lines) {
    // Money moved between our own accounts is neither in nor out.
    if (l.entry.sourceType === "MONEY_TRANSFER") continue;
    const key = LABELS[(l.entry.sourceType ?? "MANUAL").split(":")[0]] ?? "Other";
    by.set(key, (by.get(key) ?? 0) + num(l.debit) - num(l.credit));
  }
  const open = round2(num(opening._sum.debit) - num(opening._sum.credit));
  const rows = [...by.entries()].map(([label, amount]) => ({ label, amount: round2(amount) }));
  const net = round2(rows.reduce((t, r) => t + r.amount, 0));
  return { opening: open, rows, net, closing: round2(open + net) };
}

const BUCKETS = ["Not due", "1–30", "31–60", "61–90", "90+"] as const;
function bucketOf(daysOverdue: number) {
  if (daysOverdue <= 0) return 0;
  if (daysOverdue <= 30) return 1;
  if (daysOverdue <= 60) return 2;
  if (daysOverdue <= 90) return 3;
  return 4;
}

/** Advances still held per customer, of one of our companies (the ledger is not split by company). */
async function advancesOfCompany(asOf: Date, companyId: string, business?: Business) {
  const receipts = await db().customerReceipt.findMany({ where: { companyId, business, date: { lte: asOf } }, select: { customerId: true, amount: true, allocations: { where: { date: { lte: asOf } }, select: { amount: true } }, refunds: { where: { cancelledAt: null, date: { lte: asOf } }, select: { amount: true } } } });
  const held = new Map<string, number>();
  for (const r of receipts) held.set(r.customerId, round2((held.get(r.customerId) ?? 0) + unusedOf(r)));
  return [...held].map(([partyId, credit]) => ({ partyId, _sum: { credit, debit: 0 } }));
}

/** Customer receivable aging by due date, net of advances held; for all our companies or one. */
export async function receivableAging(asOf: Date, business?: Business, companyId?: string) {
  // Gift invoices are the only sales invoices so far; they belong to Corporate Gifts.
  const invoices = business && business !== "CORPORATE_GIFTS" ? [] : await db().giftInvoice.findMany({
    where: { status: { in: ["UNPAID", "PARTIALLY_PAID"] }, date: { lte: asOf }, companyId },
    include: { customer: { select: { id: true, name: true } }, allocations: { select: { amount: true } }, creditNotes: { select: { total: true } } },
  });
  const advances = companyId ? await advancesOfCompany(asOf, companyId, business) : await db().journalLine.groupBy({ by: ["partyId"], where: { business, account: { code: ACC.CUSTOMER_ADVANCES }, entry: { date: { lte: asOf } } }, _sum: { debit: true, credit: true } });
  const rows = new Map<string, { id: string; name: string; buckets: number[]; total: number; advance: number }>();
  for (const inv of invoices) {
    const open = openAmount(inv);
    if (open <= 0) continue;
    const row = rows.get(inv.customer.id) ?? { id: inv.customer.id, name: inv.customer.name, buckets: [0, 0, 0, 0, 0], total: 0, advance: 0 };
    const days = Math.floor((asOf.getTime() - (inv.dueDate ?? inv.date).getTime()) / 86_400_000);
    row.buckets[bucketOf(days)] = round2(row.buckets[bucketOf(days)] + open);
    row.total = round2(row.total + open);
    rows.set(inv.customer.id, row);
  }
  for (const a of advances) {
    if (!a.partyId) continue;
    const amount = round2(num(a._sum.credit) - num(a._sum.debit));
    if (amount <= 0) continue;
    const row = rows.get(a.partyId);
    if (row) row.advance = amount;
    else {
      const customer = await db().customer.findUnique({ where: { id: a.partyId }, select: { name: true } });
      rows.set(a.partyId, { id: a.partyId, name: customer?.name ?? "Unknown", buckets: [0, 0, 0, 0, 0], total: 0, advance: amount });
    }
  }
  return { buckets: BUCKETS, rows: [...rows.values()].sort((a, b) => b.total - a.total) };
}

/**
 * Supplier payable aging. Bills (credits to Payable) are settled oldest first by payments
 * (debits); what is left is aged by its date.
 */
export async function payableAging(asOf: Date, business?: Business, companyId?: string | null) {
  const lines = await db().journalLine.findMany({
    where: { business, account: { code: ACC.PAYABLE }, partyType: "SUPPLIER", entry: { companyId, date: { lte: asOf } } },
    select: { partyId: true, debit: true, credit: true, entry: { select: { date: true } } },
    orderBy: { entry: { date: "asc" } },
  });
  const suppliers = await db().supplier.findMany({ select: { id: true, name: true } });
  const names = new Map(suppliers.map((s) => [s.id, s.name]));
  const byParty = new Map<string, typeof lines>();
  for (const l of lines) byParty.set(l.partyId!, [...(byParty.get(l.partyId!) ?? []), l]);
  const rows = [...byParty.entries()].map(([partyId, ls]) => {
    let paid = ls.reduce((t, l) => t + num(l.debit), 0);
    const buckets = [0, 0, 0, 0, 0];
    for (const bill of ls.filter((l) => num(l.credit) > 0)) {
      const used = Math.min(paid, num(bill.credit));
      paid -= used;
      const open = num(bill.credit) - used;
      if (open <= 0) continue;
      const days = Math.floor((asOf.getTime() - bill.entry.date.getTime()) / 86_400_000);
      buckets[bucketOf(days)] += open;
    }
    const total = round2(buckets.reduce((t, b) => t + b, 0) - paid);
    return { id: partyId, name: names.get(partyId) ?? "Unknown", buckets: buckets.map(round2), total };
  });
  return { buckets: ["Today", "1–30 days", "31–60", "61–90", "90+"], rows:rows.filter((r) => r.total !== 0).sort((a, b) => b.total - a.total) };
}

/** Lines of one account (optionally one customer or supplier) with a running balance. */
export async function accountLedger(accountId: string, { from, to, business, companyId }: Period, partyId?: string) {
  const account = await db().account.findUnique({ where: { id: accountId } });
  if (!account) throw notFound("Account");
  const where = { accountId, business, ...(partyId ? { partyId } : {}) };
  const [opening, lines] = await Promise.all([
    db().journalLine.aggregate({ where: { ...where, entry: { companyId, date: { lt: from } } }, _sum: { debit: true, credit: true } }),
    db().journalLine.findMany({
      where: { ...where, entry: { companyId, date: { gte: from, lte: to } } },
      orderBy: [{ entry: { date: "asc" } }, { entry: { no: "asc" } }],
      include: { entry: { select: { id: true, no: true, date: true, memo: true, sourceType: true, sourceNo: true } } },
    }),
  ]);
  let running = round2(num(opening._sum.debit) - num(opening._sum.credit));
  const openingBalance = running;
  return {
    account,
    opening: openingBalance,
    lines: lines.map((l) => {
      running = round2(running + num(l.debit) - num(l.credit));
      return { id: l.id, entry: l.entry, debit: num(l.debit), credit: num(l.credit), memo: l.memo, business: l.business, balance: running };
    }),
    closing: running,
  };
}
