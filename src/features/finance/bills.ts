import { z } from "zod";
import { badRequest, notFound } from "@/lib/api/errors";
import { recordApproval } from "@/lib/approvals";
import type { Actor } from "@/lib/auth/actor";
import { DOC, nextDocNo } from "@/lib/doc-no";
import { notify } from "@/features/notifications/server";
import { transaction, type Tx } from "@/lib/prisma/client";
import { dateField, optionalDate, optionalText, requiredText, todayIso } from "@/lib/validation";

/**
 * The bill is the paper the customer pays on. It is made from an invoice (same amount, no second
 * ledger entry), printed, and its submission is recorded: who gave it to whom, when and how.
 */

async function openInvoice(tx: Tx, id: string) {
  // Two people at once must not use up two bill numbers.
  await tx.$queryRaw`SELECT "id" FROM "GiftInvoice" WHERE "id" = ${id} FOR UPDATE`;
  const inv = await tx.giftInvoice.findUnique({ where: { id }, include: { customer: { select: { name: true } }, order: { select: { ownerId: true } } } });
  if (!inv) throw notFound("Invoice");
  if (inv.status === "CANCELLED") throw badRequest("This invoice is cancelled; there is nothing to bill.");
  return inv;
}

export const billSchema = z.object({ date: dateField, attention: optionalText, notes: optionalText });

/** Makes the bill with its own number, or corrects it until the customer has it. */
export function prepareBill(id: string, input: z.infer<typeof billSchema>, actor: Actor) {
  return transaction(async (tx) => {
    const inv = await openInvoice(tx, id);
    if (inv.billSubmittedAt) throw badRequest("The customer already has this bill. Take the submission back first to change it.");
    if (input.date < inv.date) throw badRequest("The bill cannot be older than its invoice.");
    const billNo = inv.billNo ?? (await nextDocNo(tx, DOC.BILL, input.date));
    if (!inv.billNo) await recordApproval(tx, actor, { entityType: "GIFT_INVOICE", entityId: id, action: `Bill ${billNo} made`, decision: "DONE" });
    return tx.giftInvoice.update({ where: { id }, data: { billNo, billDate: input.date, billAttention: input.attention, billNotes: input.notes } });
  });
}

export const billSubmitSchema = z.object({
  date: dateField,
  method: z.enum(["BY_HAND", "COURIER", "EMAIL", "PORTAL"]),
  submittedBy: requiredText("Submitted by"),
  receivedBy: optionalText,
  reference: optionalText,
  /** The customer's payment days often start when they get the bill. Left out: not changed. */
  dueDate: optionalDate,
});

/** The customer has the bill. */
export function submitBill(id: string, input: z.infer<typeof billSubmitSchema>, actor: Actor) {
  return transaction(async (tx) => {
    const inv = await openInvoice(tx, id);
    if (!inv.billNo || !inv.billDate) throw badRequest("Make the bill first.");
    if (inv.billSubmittedAt) throw badRequest("This bill is already submitted.");
    if (input.date < inv.billDate) throw badRequest("The bill cannot be submitted before its date.");
    if (input.date > new Date(`${todayIso()}T00:00:00Z`)) throw badRequest("The submission date is in the future.");
    if (input.dueDate && input.dueDate < input.date) throw badRequest("The payment cannot be due before the bill was submitted.");
    await recordApproval(tx, actor, { entityType: "GIFT_INVOICE", entityId: id, action: `Bill ${inv.billNo} submitted`, decision: "DONE", reason: [input.receivedBy && `Received by ${input.receivedBy}`, input.reference && `ref. ${input.reference}`].filter(Boolean).join(", ") || null });
    await notify(tx, actor, { users: [inv.order.ownerId] }, { type: "ORDER", title: `Bill ${inv.billNo} was submitted to ${inv.customer.name}`, body: input.receivedBy ? `Received by ${input.receivedBy}` : null, href: `/gifts/orders/${inv.orderId}` });
    return tx.giftInvoice.update({
      where: { id },
      data: { billSubmittedAt: input.date, billMethod: input.method, billSubmittedBy: input.submittedBy, billReceivedBy: input.receivedBy, billReference: input.reference, ...(input.dueDate ? { dueDate: input.dueDate } : {}) },
    });
  });
}

/** The customer gave the bill back, or the submission was recorded by mistake. The number stays. */
export function withdrawBill(id: string, reason: string, actor: Actor) {
  return transaction(async (tx) => {
    const inv = await openInvoice(tx, id);
    if (!inv.billSubmittedAt) throw badRequest("This bill is not submitted.");
    await recordApproval(tx, actor, { entityType: "GIFT_INVOICE", entityId: id, action: `Bill ${inv.billNo} taken back`, decision: "DONE", reason });
    return tx.giftInvoice.update({ where: { id }, data: { billSubmittedAt: null, billMethod: null, billSubmittedBy: null, billReceivedBy: null, billReference: null } });
  });
}
