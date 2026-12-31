import { z } from "zod";
import { getGiftsSettings } from "@/features/admin/settings";
import { approvalOf, decideApproval, openApproval, resolveStages } from "@/features/approvals/server";
import { applyAdvanceTx, applyOrderAdvances, LIVE_REFUNDS, moneyOf, PAYMENT_METHODS, postReceipt, refreshInvoice } from "@/features/finance/server";
import { checkExtra, postSupplierPayment } from "@/features/purchase/server";
import type { PaymentChange } from "@/generated/prisma/client";
import { moneyAccount, reverse, versionedId } from "@/lib/accounting";
import { badRequest, notFound } from "@/lib/api/errors";
import { purchaseStagesFor } from "@/lib/approval-levels";
import { recordApproval } from "@/lib/approvals";
import type { Actor } from "@/lib/auth/actor";
import { formatMoney, num, round2 } from "@/lib/money";
import { db, transaction, type Tx } from "@/lib/prisma/client";
import { dateField, optionalText, requiredText, toDateInput, uuid } from "@/lib/validation";

/**
 * Corrections of saved supplier payments and customer receipts. A change waits for the stages in
 * Settings; only then the first ledger entry is taken back and the corrected one is posted.
 */

export type PaymentKind = "SUPPLIER_PAYMENT" | "CUSTOMER_RECEIPT";

export const paymentChangeSchema = z.object({
  date: dateField,
  amount: z.coerce.number().positive("Enter the amount"),
  /** Of a receipt: the part of the amount the customer kept back. Left out: as before. */
  vatKept: z.coerce.number().min(0).optional(),
  aitKept: z.coerce.number().min(0).optional(),
  method: z.enum(PAYMENT_METHODS),
  accountId: uuid,
  reference: optionalText,
  notes: optionalText,
  reason: requiredText("Reason for the change"),
  confirmExtra: z.boolean().default(false),
});

/** The values of a payment that may change, as kept in PaymentChange. */
interface Values {
  date: string;
  amount: number;
  /** Receipts only. */
  vatKept?: number;
  aitKept?: number;
  method: (typeof PAYMENT_METHODS)[number];
  accountId: string;
  account: string;
  reference: string | null;
  notes: string | null;
}

async function loadPayment(tx: Tx, kind: PaymentKind, id: string) {
  const account = { select: { id: true, name: true, code: true } };
  if (kind === "SUPPLIER_PAYMENT") {
    await tx.$queryRaw`SELECT "id" FROM "SupplierPayment" WHERE "id" = ${id} FOR UPDATE`;
    const p = await tx.supplierPayment.findUnique({ where: { id }, include: { account, supplier: { select: { name: true } } } });
    if (!p) throw notFound("Payment");
    return { ...p, party: p.supplier.name };
  }
  await tx.$queryRaw`SELECT "id" FROM "CustomerReceipt" WHERE "id" = ${id} FOR UPDATE`;
  const r = await tx.customerReceipt.findUnique({ where: { id }, include: { account, customer: { select: { name: true } } } });
  if (!r) throw notFound("Receipt");
  return { ...r, party: r.customer.name };
}

export function requestPaymentChange(kind: PaymentKind, id: string, input: z.infer<typeof paymentChangeSchema>, actor: Actor) {
  return transaction(async (tx) => {
    const payment = await loadPayment(tx, kind, id);
    if (await tx.paymentChange.findFirst({ where: { entityType: kind, entityId: id, status: "PENDING" } })) throw badRequest("A change of this payment is already waiting for approval.");
    const account = await moneyAccount(tx, input.accountId, input.method);
    const before: Values = { date: toDateInput(payment.date), amount: num(payment.amount), method: payment.method, accountId: payment.accountId ?? "", account: payment.account?.name ?? "", reference: payment.reference, notes: payment.notes };
    const after: Values = { date: toDateInput(input.date), amount: round2(input.amount), method: input.method, accountId: account.id, account: account.name, reference: input.reference, notes: input.notes };
    if ("vatKept" in payment) {
      Object.assign(before, { vatKept: num(payment.vatKept), aitKept: num(payment.aitKept) });
      Object.assign(after, { vatKept: round2(input.vatKept ?? num(payment.vatKept)), aitKept: round2(input.aitKept ?? num(payment.aitKept)) });
      await checkReceiptChange(tx, id, after);
    }
    if (!(Object.keys(after) as (keyof Values)[]).some((k) => before[k] !== after[k])) throw badRequest("Nothing was changed.");
    if ("supplierId" in payment && after.amount > before.amount) await checkExtra(tx, { supplierId: payment.supplierId, poId: payment.poId, amount: after.amount, confirmExtra: input.confirmExtra }, id);

    const change = await tx.paymentChange.create({ data: { entityType: kind, entityId: id, before: { ...before }, after: { ...after }, reason: input.reason, requestedBy: actor.id, requestedName: actor.name } });
    const levels = await resolveStages(purchaseStagesFor((await getGiftsSettings(tx)).paymentApproval, Math.max(before.amount, after.amount)), tx);
    if (!levels.length) {
      await recordApproval(tx, actor, { entityType: kind, entityId: id, action: "Change of payment", decision: "DONE", reason: input.reason });
      await apply(tx, change, actor);
      return { status: "APPROVED" };
    }
    const reason = `${before.amount === after.amount ? "Details changed" : `${formatMoney(before.amount)} → ${formatMoney(after.amount)}`}: ${input.reason}`;
    await openApproval(tx, actor, { entityType: kind, entityId: id, docNo: payment.no, party: payment.party, action: "Change of payment", reason, levels });
    return { status: "PENDING" };
  });
}

export const changeDecisionSchema = z.object({ approve: z.boolean(), reason: optionalText });

export function decidePaymentChange(kind: PaymentKind, id: string, input: z.infer<typeof changeDecisionSchema>, actor: Actor) {
  if (!input.approve && !input.reason) throw badRequest("Give the reason for rejecting.");
  return transaction(async (tx) => {
    await loadPayment(tx, kind, id);
    const change = await tx.paymentChange.findFirst({ where: { entityType: kind, entityId: id, status: "PENDING" } });
    if (!change) throw badRequest("No change of this payment is waiting for approval.");
    const result = await decideApproval(tx, actor, { entityType: kind, entityId: id }, { ...input, action: "Change of payment" });
    if (result === "APPROVED") await apply(tx, change, actor);
    if (result === "REJECTED") await tx.paymentChange.update({ where: { id: change.id }, data: { status: "REJECTED", decidedAt: new Date() } });
    return { status: result };
  });
}

/** The tax kept back and the refunds already paid must fit into the new amount. */
async function checkReceiptChange(tx: Tx, receiptId: string, after: Values) {
  moneyOf({ amount: after.amount, vatKept: after.vatKept ?? 0, aitKept: after.aitKept ?? 0 });
  const refunded = await refundedOf(tx, receiptId);
  if (after.amount + 0.009 < refunded) throw badRequest(`${formatMoney(refunded)} of this receipt was already refunded, so it cannot be less than that.`);
}
async function refundedOf(tx: Tx, receiptId: string) {
  const refunds = await tx.customerRefund.findMany({ where: { receiptId, ...LIVE_REFUNDS.where }, select: { amount: true } });
  return round2(refunds.reduce((t, r) => t + num(r.amount), 0));
}

/** Takes the old entry back on its own date and posts the corrected payment. */
async function apply(tx: Tx, change: PaymentChange, actor: Actor) {
  const kind = change.entityType as PaymentKind;
  const { date, amount, method, accountId, reference, notes } = change.after as unknown as Values;
  const payment = await loadPayment(tx, kind, change.entityId);
  const account = await moneyAccount(tx, accountId, method);
  const data = { date: new Date(`${date}T00:00:00Z`), amount, method, accountId, reference, notes, version: payment.version + 1 };
  const extra = "supplierId" in payment ? await checkExtra(tx, { supplierId: payment.supplierId, poId: payment.poId, amount, confirmExtra: true }, payment.id) : 0;
  await reverse(tx, kind, versionedId(payment), payment.date, actor.id);
  if ("supplierId" in payment) {
    await postSupplierPayment(tx, await tx.supplierPayment.update({ where: { id: payment.id }, data: { ...data, extra } }), account.code, actor);
  } else {
    const values = change.after as unknown as Values;
    await checkReceiptChange(tx, payment.id, values);
    await cutAllocations(tx, payment.id, round2(amount - (await refundedOf(tx, payment.id))), actor);
    // A change asked for before receipts had these fields leaves them as they are.
    const receipt = await tx.customerReceipt.update({ where: { id: payment.id }, data: { ...data, vatKept: values.vatKept, aitKept: values.aitKept }, include: { allocations: { select: { id: true, amount: true } } } });
    const ownEntry = await entriesOf(tx, receipt.allocations.map((a) => a.id));
    const direct = receipt.allocations.filter((a) => !ownEntry.has(a.id));
    await tx.receiptAllocation.updateMany({ where: { id: { in: direct.map((a) => a.id) } }, data: { date: data.date } });
    await postReceipt(tx, receipt, account.code, round2(direct.reduce((t, a) => t + num(a.amount), 0)), actor);
    if (receipt.giftOrderId) await applyOrderAdvances(tx, receipt.giftOrderId, data.date, actor);
  }
  await tx.paymentChange.update({ where: { id: change.id }, data: { status: "APPROVED", decidedAt: new Date() } });
}

/** Allocations with a ledger entry of their own: advances used later, not money applied at once. */
async function entriesOf(tx: Tx, ids: string[]) {
  const entries = await tx.journalEntry.findMany({ where: { sourceType: "RECEIPT_ALLOCATION", sourceId: { in: ids } }, select: { sourceId: true } });
  return new Set(entries.map((e) => e.sourceId!));
}

/** A receipt that turns out smaller pays less of its invoices, the latest applied first. */
async function cutAllocations(tx: Tx, receiptId: string, amount: number, actor: Actor) {
  const allocations = await tx.receiptAllocation.findMany({ where: { receiptId }, orderBy: [{ date: "desc" }, { createdAt: "desc" }] });
  const ownEntry = await entriesOf(tx, allocations.map((a) => a.id));
  let over = round2(allocations.reduce((t, a) => t + num(a.amount), 0) - amount);
  for (const a of allocations) {
    if (over <= 0.009) break;
    // Freed by a credit note: it already lowers what the receipt pays.
    if (num(a.amount) <= 0) continue;
    const cut = Math.min(over, num(a.amount));
    const left = round2(num(a.amount) - cut);
    over = round2(over - cut);
    if (ownEntry.has(a.id)) await reverse(tx, "RECEIPT_ALLOCATION", a.id, a.date, actor.id);
    if (left > 0 && !ownEntry.has(a.id)) await tx.receiptAllocation.update({ where: { id: a.id }, data: { amount: left } });
    else {
      await tx.receiptAllocation.delete({ where: { id: a.id } });
      if (left > 0) await applyAdvanceTx(tx, { receiptId, invoiceId: a.invoiceId, amount: left, date: a.date }, actor);
    }
    await refreshInvoice(tx, a.invoiceId);
  }
}

/** The changes of a payment and the approval of the latest one, for its page. */
export async function paymentChanges(kind: PaymentKind, id: string) {
  const [changes, approval] = await Promise.all([db().paymentChange.findMany({ where: { entityType: kind, entityId: id }, orderBy: { createdAt: "desc" } }), approvalOf({ entityType: kind, entityId: id })]);
  return { changes, approval: approval?.status === "PENDING" ? approval : null };
}
