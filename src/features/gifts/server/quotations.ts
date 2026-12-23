import { z } from "zod";
import { getGiftsSettings } from "@/features/admin/settings";
import { badRequest, notFound } from "@/lib/api/errors";
import { recordApproval } from "@/lib/approvals";
import type { Actor } from "@/lib/auth/actor";
import { DOC, nextDocNo, nextMasterCode } from "@/lib/doc-no";
import { lowMarginCount, marginOf, markupOf, num, priceForMargin, priceForMarkup, round2 } from "@/lib/money";
import { db, transaction, type Tx } from "@/lib/prisma/client";
import { amount, dateField, optionalDate, optionalText, uuid } from "@/lib/validation";
import { unitCostOf } from "./inquiries";

const today = () => new Date(new Date().toISOString().slice(0, 10));

export function quotationTotals(q: { discount: unknown; vatPct: unknown; items: { qty: unknown; unitPrice: unknown; unitCost: unknown }[] }) {
  const subtotal = round2(q.items.reduce((t, i) => t + num(i.qty) * num(i.unitPrice), 0));
  const cost = round2(q.items.reduce((t, i) => t + num(i.qty) * num(i.unitCost), 0));
  const discount = num(q.discount);
  const net = round2(subtotal - discount);
  const vat = round2((net * num(q.vatPct)) / 100);
  return { subtotal, discount, net, vat, total: round2(net + vat), cost, profit: round2(net - cost), marginPct: marginOf(net, cost), markupPct: markupOf(net, cost) };
}

/** Sent quotations past their validity become Expired (checked whenever quotations are read). */
async function expireOverdue() {
  await db().giftQuotation.updateMany({ where: { status: "SENT", validUntil: { lt: today() } }, data: { status: "EXPIRED" } });
}

export async function listQuotations() {
  await expireOverdue();
  const rows = await db().giftQuotation.findMany({
    orderBy: [{ date: "desc" }, { no: "desc" }, { revision: "desc" }],
    include: { customer: { select: { id: true, name: true } }, inquiry: { select: { id: true, no: true } }, items: { select: { qty: true, unitPrice: true, unitCost: true } } },
  });
  return rows.map(({ items, ...q }) => ({ ...q, ...quotationTotals({ ...q, items }) }));
}

export async function getQuotation(id: string) {
  await expireOverdue();
  const q = await db().giftQuotation.findUnique({
    where: { id },
    include: {
      customer: true,
      inquiry: { select: { id: true, no: true, contactPerson: true, occasion: true } },
      items: { orderBy: { lineNo: "asc" } },
      order: { select: { id: true, no: true } },
    },
  });
  if (!q) throw notFound("Quotation");
  const [revisions, approvals, settings] = await Promise.all([
    db().giftQuotation.findMany({ where: { no: q.no }, orderBy: { revision: "asc" }, select: { id: true, revision: true, status: true, date: true } }),
    db().approvalEvent.findMany({ where: { entityType: "GIFT_QUOTATION", entityId: id }, orderBy: { at: "asc" } }),
    getGiftsSettings(),
  ]);
  const lowMarginLines = lowMarginCount(q.items, q.discount, settings.minMarginPct);
  return { ...q, totals: quotationTotals(q), revisions, approvals, minMarginPct: settings.minMarginPct, lowMarginLines };
}

export const newQuotationSchema = z.object({
  pricingMethod: z.enum(["MARGIN", "MARKUP"]).default("MARGIN"),
  pct: z.coerce.number().min(0).max(1000).optional(),
});

function priced(unitCost: number, unitPrice: number) {
  return { unitCost, unitPrice, marginPct: marginOf(unitPrice, unitCost), markupPct: markupOf(unitPrice, unitCost) };
}

/** Prices every costed inquiry item by margin or markup and opens a draft quotation. */
export async function createQuotationFromInquiry(inquiryId: string, input: z.infer<typeof newQuotationSchema>, actor: Actor) {
  const settings = await getGiftsSettings();
  const inquiry = await db().giftInquiry.findUnique({ where: { id: inquiryId }, include: { items: { orderBy: { lineNo: "asc" } }, customer: { select: { paymentTerms: true } } } });
  if (!inquiry) throw notFound("Inquiry");
  if (inquiry.status === "WON" || inquiry.status === "LOST") throw badRequest("This inquiry is closed.");
  const pct = input.pct ?? settings.defaultMarginPct;
  const items = inquiry.items.map((item) => {
    const unitCost = unitCostOf(item);
    const unitPrice = input.pricingMethod === "MARGIN" ? priceForMargin(unitCost, pct) : priceForMarkup(unitCost, pct);
    return { lineNo: item.lineNo, inquiryItemId: item.id, productId: item.productId, description: item.description, qty: item.qty, ...priced(unitCost, unitPrice) };
  });
  const uncosted = inquiry.items.filter((_, i) => items[i].unitCost <= 0).map((i) => i.description);
  if (uncosted.length) throw badRequest(`Cost these items first (select a supplier offer or enter the purchase cost): ${uncosted.join(", ")}.`);
  return transaction(async (tx) => {
    const date = today();
    return tx.giftQuotation.create({
      data: {
        no: await nextDocNo(tx, DOC.QUOTATION, date),
        inquiryId,
        customerId: inquiry.customerId,
        date,
        validUntil: new Date(date.getTime() + settings.quotationValidityDays * 86_400_000),
        pricingMethod: input.pricingMethod,
        vatPct: settings.defaultVatPct,
        terms: settings.defaultTerms,
        paymentTerms: inquiry.customer.paymentTerms,
        createdBy: actor.id,
        items: { create: items },
      },
    });
  });
}

export const quotationUpdateSchema = z.object({
  date: dateField,
  validUntil: optionalDate,
  pricingMethod: z.enum(["MARGIN", "MARKUP"]),
  discount: amount.default(0),
  vatPct: z.coerce.number().min(0).max(100).default(0),
  terms: optionalText,
  paymentTerms: optionalText,
  notes: optionalText,
  items: z.array(z.object({ id: uuid, unitPrice: amount, description: z.string().trim().min(1) })).min(1),
});

/** Only drafts change. Approved versions are locked: a change needs a new revision. */
export async function updateQuotation(id: string, input: z.infer<typeof quotationUpdateSchema>) {
  return transaction(async (tx) => {
    const q = await tx.giftQuotation.findUnique({ where: { id }, include: { items: true } });
    if (!q) throw notFound("Quotation");
    if (q.status !== "DRAFT") throw badRequest("Only a draft can be changed. Make a new revision instead.");
    const byId = new Map(q.items.map((i) => [i.id, i]));
    for (const line of input.items) {
      const item = byId.get(line.id);
      if (!item) throw badRequest("A quotation line was not found; reload and try again.");
      await tx.giftQuotationItem.update({ where: { id: line.id }, data: { ...priced(num(item.unitCost), line.unitPrice), description: line.description } });
    }
    const saved = await tx.giftQuotationItem.findMany({ where: { quotationId: id }, select: { qty: true, unitPrice: true } });
    if (input.discount > round2(saved.reduce((t, i) => t + num(i.qty) * num(i.unitPrice), 0))) throw badRequest("The discount is more than the quotation amount.");
    const { items: _items, ...header } = input;
    return tx.giftQuotation.update({ where: { id }, data: header });
  });
}

/** Draft → Approved, or → Pending approval when a line is under the minimum margin after the discount. */
export async function submitQuotation(id: string, actor: Actor) {
  const { minMarginPct } = await getGiftsSettings();
  return transaction(async (tx) => {
    const q = await tx.giftQuotation.findUnique({ where: { id }, include: { items: true } });
    if (!q) throw notFound("Quotation");
    if (q.status !== "DRAFT") throw badRequest("Only a draft can be submitted.");
    const low = lowMarginCount(q.items, q.discount, minMarginPct);
    const status = low ? "PENDING_APPROVAL" : "APPROVED";
    await recordApproval(tx, actor, {
      entityType: "GIFT_QUOTATION",
      entityId: id,
      action: "Low margin",
      decision: low ? "REQUESTED" : "DONE",
      reason: low ? `${low} line(s) below the ${minMarginPct}% minimum margin after discount` : "Margins within policy",
    });
    return tx.giftQuotation.update({ where: { id }, data: { status, approvedBy: low ? null : "Policy" } });
  });
}

export const decisionSchema = z.object({ approve: z.boolean(), reason: optionalText });

export async function decideQuotation(id: string, input: z.infer<typeof decisionSchema>, actor: Actor) {
  if (!input.approve && !input.reason) throw badRequest("Give the reason for rejecting.");
  return transaction(async (tx) => {
    const q = await tx.giftQuotation.findUnique({ where: { id }, select: { status: true } });
    if (!q) throw notFound("Quotation");
    if (q.status !== "PENDING_APPROVAL") throw badRequest("This quotation is not waiting for approval.");
    await recordApproval(tx, actor, { entityType: "GIFT_QUOTATION", entityId: id, action: "Low margin", decision: input.approve ? "APPROVED" : "REJECTED", reason: input.reason });
    // A rejected approval sends the version back to draft so the prices can be changed.
    return tx.giftQuotation.update({ where: { id }, data: input.approve ? { status: "APPROVED", approvedBy: actor.name } : { status: "DRAFT" } });
  });
}

export async function sendQuotation(id: string) {
  return transaction(async (tx) => {
    const q = await tx.giftQuotation.findUnique({ where: { id } });
    if (!q) throw notFound("Quotation");
    if (q.status === "DRAFT") throw badRequest("Submit the quotation for approval first.");
    if (q.status === "PENDING_APPROVAL") throw badRequest("Waiting for the owner or general manager to approve the low margin.");
    if (q.status !== "APPROVED") throw badRequest("Only an approved quotation can be sent.");
    await tx.giftInquiry.update({ where: { id: q.inquiryId }, data: { status: "QUOTED" } });
    return tx.giftQuotation.update({ where: { id }, data: { status: "SENT" } });
  });
}

const REVISABLE = ["PENDING_APPROVAL", "APPROVED", "SENT", "REJECTED", "EXPIRED"];

/** New revision (same number, revision + 1) as a draft; the old version is kept as Superseded. */
export async function reviseQuotation(id: string, actor: Actor) {
  return transaction(async (tx) => {
    const q = await tx.giftQuotation.findUnique({ where: { id }, include: { items: true } });
    if (!q) throw notFound("Quotation");
    if (!REVISABLE.includes(q.status)) throw badRequest("A draft can be edited directly; accepted and superseded versions cannot be revised.");
    const latest = await tx.giftQuotation.findFirst({ where: { no: q.no }, orderBy: { revision: "desc" }, select: { revision: true } });
    if (latest && latest.revision !== q.revision) throw badRequest("A newer revision already exists.");
    await tx.giftQuotation.update({ where: { id }, data: { status: "SUPERSEDED" } });
    const { id: _id, items, createdAt: _c, updatedAt: _u, status: _s, approvedBy: _a, revision, ...rest } = q;
    const date = today();
    const { quotationValidityDays } = await getGiftsSettings(tx);
    return tx.giftQuotation.create({
      data: {
        ...rest,
        revision: revision + 1,
        date,
        validUntil: new Date(date.getTime() + quotationValidityDays * 86_400_000),
        createdBy: actor.id,
        status: "DRAFT",
        items: { create: items.map(({ id: _i, quotationId: _q, ...item }) => item) },
      },
    });
  });
}

export const rejectSchema = z.object({ reason: optionalText });

export async function rejectQuotation(id: string, input: z.infer<typeof rejectSchema>, actor: Actor) {
  return transaction(async (tx) => {
    const q = await tx.giftQuotation.findUnique({ where: { id }, select: { status: true } });
    if (!q) throw notFound("Quotation");
    if (q.status !== "SENT") throw badRequest("Only a sent quotation can be marked as rejected by the customer.");
    await recordApproval(tx, actor, { entityType: "GIFT_QUOTATION", entityId: id, action: "Customer response", decision: "REJECTED", reason: input.reason });
    return tx.giftQuotation.update({ where: { id }, data: { status: "REJECTED" } });
  });
}

export const acceptSchema = z.object({
  customerPoNo: optionalText,
  deliveryDate: optionalDate,
  deliveryAddress: optionalText,
});

/** Gift lines typed as free text become catalogue products when the order is confirmed. */
async function productFor(tx: Tx, item: { productId: string | null; description: string; unitCost: unknown; unitPrice: unknown }) {
  if (item.productId) return item.productId;
  const product = await tx.product.create({
    data: { sku: await nextMasterCode(tx, DOC.PRODUCT), name: item.description.slice(0, 190), category: "Corporate Gifts", standardCost: round2(num(item.unitCost)), sellingPrice: round2(num(item.unitPrice)) },
  });
  return product.id;
}

/** Customer accepted this revision: it becomes a sales order (a snapshot) and the inquiry is won. */
export async function acceptQuotation(id: string, input: z.infer<typeof acceptSchema>, actor: Actor) {
  return transaction(async (tx) => {
    const q = await tx.giftQuotation.findUnique({ where: { id }, include: { items: { orderBy: { lineNo: "asc" } }, order: true, customer: { select: { deliveryAddress: true } } } });
    if (!q) throw notFound("Quotation");
    if (q.status !== "SENT") throw badRequest(q.status === "EXPIRED" ? "This quotation has expired; make a new revision." : "Only a sent quotation can be accepted.");
    if (q.order) throw badRequest(`Order ${q.order.no} already exists for this quotation.`);
    const date = today();
    const items = [];
    for (const item of q.items) {
      const productId = await productFor(tx, item);
      if (!item.productId) {
        await tx.giftQuotationItem.update({ where: { id: item.id }, data: { productId } });
        if (item.inquiryItemId) await tx.giftInquiryItem.update({ where: { id: item.inquiryItemId }, data: { productId } });
      }
      items.push({ lineNo: item.lineNo, productId, description: item.description, qty: item.qty, unitPrice: item.unitPrice, estUnitCost: item.unitCost });
    }
    await tx.giftQuotation.update({ where: { id }, data: { status: "ACCEPTED" } });
    await tx.giftInquiry.update({ where: { id: q.inquiryId }, data: { status: "WON" } });
    await recordApproval(tx, actor, { entityType: "GIFT_QUOTATION", entityId: id, action: "Customer response", decision: "APPROVED", reason: input.customerPoNo ? `Customer PO ${input.customerPoNo}` : null });
    return tx.giftOrder.create({
      data: {
        no: await nextDocNo(tx, DOC.ORDER, date),
        date,
        customerId: q.customerId,
        inquiryId: q.inquiryId,
        quotationId: q.id,
        discount: q.discount,
        vatPct: q.vatPct,
        paymentTerms: q.paymentTerms,
        createdBy: actor.id,
        customerPoNo: input.customerPoNo,
        deliveryDate: input.deliveryDate,
        deliveryAddress: input.deliveryAddress ?? q.customer.deliveryAddress,
        items: { create: items },
      },
    });
  });
}
