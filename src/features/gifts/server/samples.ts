import { z } from "zod";
import { ACC, moneyAccount, post } from "@/lib/accounting";
import { badRequest, notFound } from "@/lib/api/errors";
import { DOC, nextDocNo } from "@/lib/doc-no";
import { num } from "@/lib/money";
import { ORDER_POS } from "@/lib/po-numbers";
import { db, transaction } from "@/lib/prisma/client";
import { amount, dateField, optionalText, optionalUuid, positiveQty, requiredText, uuid } from "@/lib/validation";

export const sampleSchema = z
  .object({
    inquiryId: uuid,
    supplierId: optionalUuid,
    description: requiredText("Description"),
    qty: positiveQty.default(1),
    cost: amount.default(0),
    /** Put the sample price into the cost of the next quotation. */
    addToPrice: z.boolean().default(true),
    paidFrom: z.enum(["PAYABLE", "CASH", "BANK"]).default("PAYABLE"),
    /** Account it is paid from, when it is not owed to the supplier. */
    accountId: optionalUuid,
    requestedAt: dateField,
    notes: optionalText,
  })
  .refine((s) => s.paidFrom !== "PAYABLE" || s.supplierId || s.cost === 0, { message: "Choose the supplier who will be paid for the sample", path: ["supplierId"] });

export function listSamples() {
  return db().giftSample.findMany({
    orderBy: { createdAt: "desc" },
    include: { supplier: { select: { id: true, name: true } }, inquiry: { select: { id: true, no: true, orders: ORDER_POS, customer: { select: { id: true, name: true } } } } },
  });
}

export function createSample(input: z.infer<typeof sampleSchema>, userId: string) {
  return transaction(async (tx) => {
    const inquiry = await tx.giftInquiry.findUnique({ where: { id: input.inquiryId }, select: { id: true } });
    if (!inquiry) throw notFound("Inquiry");
    return tx.giftSample.create({ data: { ...input, accountId: input.paidFrom === "PAYABLE" ? null : (await moneyAccount(tx, input.accountId, input.paidFrom)).id, no: await nextDocNo(tx, DOC.SAMPLE, input.requestedAt), createdBy: userId } });
  });
}

export const sampleUpdateSchema = z.object({
  status: z.enum(["REQUESTED", "RECEIVED", "APPROVED", "REJECTED"]),
  date: dateField,
  cost: amount.optional(),
  /** Can be set until the cost is posted; empty keeps the supplier of the request. */
  supplierId: optionalUuid,
  addToPrice: z.boolean().optional(),
  customerFeedback: optionalText,
  notes: optionalText,
});

/**
 * Moves a sample along requested → received → approved / rejected. When it is received
 * its cost is final and is posted (sample costs, charged to the inquiry's order profit).
 * A sample rejected before it was received costs nothing. Also possible once the inquiry is
 * won or lost, because the supplier still has to be paid.
 */
export function updateSample(id: string, input: z.infer<typeof sampleUpdateSchema>, userId: string) {
  return transaction(async (tx) => {
    const sample = await tx.giftSample.findUnique({ where: { id } });
    if (!sample) throw notFound("Sample");
    const order = ["REQUESTED", "RECEIVED", "APPROVED", "REJECTED"];
    if (order.indexOf(input.status) < order.indexOf(sample.status) && !(sample.status === "APPROVED" && input.status === "REJECTED")) {
      throw badRequest("A sample cannot go back to an earlier step.");
    }
    const requested = sample.status === "REQUESTED";
    const neverReceived = requested && input.status === "REJECTED";
    /** Approving a requested sample means that it has arrived. */
    const received = requested && (input.status === "RECEIVED" || input.status === "APPROVED");
    const cost = neverReceived ? 0 : requested && input.cost !== undefined ? input.cost : num(sample.cost);
    const supplierId = (requested && input.supplierId) || sample.supplierId;
    if (received && cost > 0) {
      if (sample.paidFrom === "PAYABLE" && !supplierId) throw badRequest("Set the supplier before recording a sample cost.");
      // The company of the order it led to, else that of the inquiry.
      const { companyId, orders } = await tx.giftInquiry.findUniqueOrThrow({ where: { id: sample.inquiryId }, select: { companyId: true, orders: { orderBy: { createdAt: "desc" }, take: 1, select: { companyId: true } } } });
      await post(tx, {
        date: input.date,
        business: "CORPORATE_GIFTS",
        companyId: orders[0]?.companyId ?? companyId,
        memo: `Sample cost ${sample.no}: ${sample.description}`,
        sourceType: "GIFT_SAMPLE",
        sourceId: sample.id,
        sourceNo: sample.no,
        createdBy: userId,
        lines: [
          { account: ACC.SAMPLE_COSTS, debit: cost },
          sample.paidFrom === "PAYABLE"
            ? { account: ACC.PAYABLE, credit: cost, partyType: "SUPPLIER", partyId: supplierId! }
            : { account: (await moneyAccount(tx, sample.accountId, sample.paidFrom === "CASH" ? "CASH" : "BANK")).code, credit: cost },
        ],
      });
    }
    return tx.giftSample.update({
      where: { id },
      data: {
        status: input.status,
        cost,
        supplierId,
        addToPrice: neverReceived ? false : input.addToPrice,
        notes: input.notes ?? sample.notes,
        customerFeedback: input.customerFeedback ?? sample.customerFeedback,
        receivedAt: received || input.status === "RECEIVED" ? input.date : sample.receivedAt,
        decidedAt: input.status === "APPROVED" || input.status === "REJECTED" ? input.date : sample.decidedAt,
      },
    });
  });
}
