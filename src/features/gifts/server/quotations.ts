import { z } from "zod";
import { getGiftsSettings } from "@/features/admin/settings";
import { approvalOf, assertMaySign, cancelApproval, decideApproval, openApproval, resolveStages } from "@/features/approvals/server";
import { COMPANY_NAME, COMPANY_PRINT } from "@/features/masters/companies";
import { notify } from "@/features/notifications/server";
import { badRequest, notFound } from "@/lib/api/errors";
import { quotationStagesFor } from "@/lib/approval-levels";
import { recordApproval } from "@/lib/approvals";
import type { Actor } from "@/lib/auth/actor";
import { DOC, nextDocNo } from "@/lib/doc-no";
import { lowMarginCount, marginOf, markupOf, num, priceForMargin, priceForMarkup, round2, round4 } from "@/lib/money";
import { db, transaction, type Tx } from "@/lib/prisma/client";
import { PO_NOS } from "@/lib/po-numbers";
import { amount, dateField, optionalDate, optionalText, uuid } from "@/lib/validation";
import { unitCostOf } from "./inquiries";
import { assertNewPo, productFor } from "./orders";

/** Written on a quotation when it goes to the customer; the daily report counts these. */
export const SENT_EVENT = "Sent to customer";

const today = () => new Date(new Date().toISOString().slice(0, 10));

export function quotationTotals(q: { discount: unknown; vatPct: unknown; aitPct?: unknown; items: { qty: unknown; unitPrice: unknown; unitCost: unknown }[] }) {
  const subtotal = round2(q.items.reduce((t, i) => t + num(i.qty) * num(i.unitPrice), 0));
  const cost = round2(q.items.reduce((t, i) => t + num(i.qty) * num(i.unitCost), 0));
  const discount = num(q.discount);
  const net = round2(subtotal - discount);
  const vat = round2((net * num(q.vatPct)) / 100);
  // The customer keeps back AIT (and the VAT) and gives certificates for them.
  const ait = round2((net * num(q.aitPct)) / 100);
  return { subtotal, discount, net, vat, total: round2(net + vat), ait, receivable: round2(net - ait), cost, profit: round2(net - cost), marginPct: marginOf(net, cost), markupPct: markupOf(net, cost) };
}

/** Sent quotations past their validity become Expired (checked whenever quotations are read). */
async function expireOverdue() {
  await db().giftQuotation.updateMany({ where: { status: "SENT", validUntil: { lt: today() } }, data: { status: "EXPIRED" } });
}

export async function listQuotations() {
  await expireOverdue();
  const rows = await db().giftQuotation.findMany({
    orderBy: [{ date: "desc" }, { no: "desc" }, { revision: "desc" }],
    include: { customer: { select: { id: true, name: true } }, company: COMPANY_NAME, inquiry: { select: { id: true, no: true } }, order: { select: { id: true, no: true, customerPoNo: true, purchaseOrders: PO_NOS } }, items: { select: { qty: true, unitPrice: true, unitCost: true } } },
  });
  return rows.map(({ items, ...q }) => ({ ...q, ...quotationTotals({ ...q, items }) }));
}

/**
 * The sample price held by a draft and the one its inquiry has now, when they differ: a sample was
 * added, or its price changed, after the draft was made.
 */
async function sampleChange(q: { status: string; inquiryId: string; items: { qty: unknown; sampleCost: unknown }[] }) {
  if (q.status !== "DRAFT") return null;
  const samples = await db().giftSample.findMany({ where: { inquiryId: q.inquiryId, addToPrice: true }, select: { cost: true } });
  const now = round2(samples.reduce((t, s) => t + num(s.cost), 0));
  const included = q.items.reduce((t, i) => t + num(i.qty) * num(i.sampleCost), 0);
  // The cost per piece is rounded to 4 decimals, which adds up over the quantity.
  const rounding = 0.01 + q.items.reduce((t, i) => t + num(i.qty) * 0.00005, 0);
  return Math.abs(now - included) > rounding ? { included: round2(included), now } : null;
}

export async function getQuotation(id: string) {
  await expireOverdue();
  const q = await db().giftQuotation.findUnique({
    where: { id },
    include: {
      customer: true,
      company: COMPANY_PRINT,
      inquiry: { select: { id: true, no: true, contactPerson: true, occasion: true } },
      items: { orderBy: { lineNo: "asc" } },
      order: { select: { id: true, no: true, customerPoNo: true } },
    },
  });
  if (!q) throw notFound("Quotation");
  const [revisions, approvals, approval, settings] = await Promise.all([
    db().giftQuotation.findMany({ where: { no: q.no }, orderBy: { revision: "asc" }, select: { id: true, revision: true, status: true, date: true } }),
    db().approvalEvent.findMany({ where: { entityType: "GIFT_QUOTATION", entityId: id }, orderBy: { at: "asc" } }),
    approvalOf({ entityType: "GIFT_QUOTATION", entityId: id }),
    getGiftsSettings(),
  ]);
  const lowMarginLines = lowMarginCount(q.items, q.discount, settings.minMarginPct);
  const aitPct = q.aitPct === null ? settings.aitPct : num(q.aitPct);
  const { minMarginPct, defaultMarginPct, defaultTerms } = settings;
  // A line without a picture of its own shows the one of its product.
  const products = await db().product.findMany({ where: { id: { in: q.items.flatMap((i) => i.productId ?? []) } }, select: { id: true, imageUrl: true } });
  const photoOf = new Map(products.map((p) => [p.id, p.imageUrl]));
  const items = q.items.map((i) => ({ ...i, photo: i.imageUrl ?? (i.productId ? (photoOf.get(i.productId) ?? null) : null) }));
  return { ...q, items, aitPct, totals: quotationTotals({ ...q, aitPct }), revisions, approvals, approval, minMarginPct, defaultMarginPct, defaultTerms, approvalStages: await resolveStages(settings.quotationApproval), lowMarginLines, sampleChange: await sampleChange(q) };
}

export const newQuotationSchema = z.object({
  /** Left out: as in Settings. */
  pricingMethod: z.enum(["MARGIN", "MARKUP"]).optional(),
  pct: z.coerce.number().min(0).max(1000).optional(),
});

function priced(unitCost: number, unitPrice: number) {
  return { unitCost, unitPrice, marginPct: marginOf(unitPrice, unitCost), markupPct: markupOf(unitPrice, unitCost) };
}

/**
 * Prices every costed inquiry item by margin or markup and opens a draft quotation. The price of
 * samples marked for it is part of the cost, shared over the items by value.
 */
export async function createQuotationFromInquiry(inquiryId: string, input: z.infer<typeof newQuotationSchema>, actor: Actor) {
  const settings = await getGiftsSettings();
  const inquiry = await db().giftInquiry.findUnique({ where: { id: inquiryId }, include: { items: { orderBy: { lineNo: "asc" } }, customer: { select: { paymentTerms: true } }, samples: { where: { addToPrice: true }, select: { cost: true } } } });
  if (!inquiry) throw notFound("Inquiry");
  if (inquiry.status === "WON" || inquiry.status === "LOST") throw badRequest("This inquiry is closed.");
  const pct = input.pct ?? settings.defaultMarginPct;
  const pricingMethod = input.pricingMethod ?? settings.defaultPricingMethod;
  if (pricingMethod === "MARGIN" && pct >= 100) throw badRequest("A margin is a part of the selling price and must be under 100%. Use markup for more.");
  const samplePrice = inquiry.samples.reduce((t, s) => t + num(s.cost), 0);
  const goodsCost = inquiry.items.reduce((t, i) => t + num(i.qty) * unitCostOf(i), 0);
  const items = inquiry.items.map((item) => {
    const sampleCost = goodsCost > 0 ? round4((samplePrice * unitCostOf(item)) / goodsCost) : 0;
    const unitCost = round4(unitCostOf(item) + sampleCost);
    const unitPrice = pricingMethod === "MARGIN" ? priceForMargin(unitCost, pct) : priceForMarkup(unitCost, pct);
    return { lineNo: item.lineNo, inquiryItemId: item.id, productId: item.productId, description: item.description, details: [item.specifications, item.brandingNotes].filter(Boolean).join("\n") || null, qty: item.qty, sampleCost, ...priced(unitCost, unitPrice) };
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
        companyId: inquiry.companyId,
        date,
        validUntil: new Date(date.getTime() + settings.quotationValidityDays * 86_400_000),
        pricingMethod,
        vatPct: settings.defaultVatPct,
        aitPct: settings.aitPct,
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
  aitPct: z.coerce.number().min(0).max(99).optional(),
  showVat: z.boolean().optional(),
  terms: optionalText,
  paymentTerms: optionalText,
  notes: optionalText,
  items: z.array(z.object({ id: uuid, unitPrice: amount, description: z.string().trim().min(1), details: optionalText.optional(), imageUrl: optionalText.refine((v) => !v || /^https?:\/\//.test(v) || v.startsWith("/api/"), "Use an http(s) link").optional() })).min(1),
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
      await tx.giftQuotationItem.update({ where: { id: line.id }, data: { ...priced(num(item.unitCost), line.unitPrice), description: line.description, details: line.details, imageUrl: line.imageUrl } });
    }
    const saved = await tx.giftQuotationItem.findMany({ where: { quotationId: id }, select: { qty: true, unitPrice: true } });
    if (input.discount > round2(saved.reduce((t, i) => t + num(i.qty) * num(i.unitPrice), 0))) throw badRequest("The discount is more than the quotation amount.");
    const { items: _items, ...header } = input;
    return tx.giftQuotation.update({ where: { id }, data: header });
  });
}

export const printSchema = z.object({ showVat: z.boolean() });

/** With or without VAT on the PDF. The agreed prices stay the same, so it can change at any time. */
export async function setQuotationPrint(id: string, input: z.infer<typeof printSchema>) {
  const { count } = await db().giftQuotation.updateMany({ where: { id }, data: input });
  if (!count) throw notFound("Quotation");
  return { id, ...input };
}

/** Draft → Pending approval in the stages from Settings that apply to its margin, or → Approved when there are none. */
export async function submitQuotation(id: string, actor: Actor) {
  const settings = await getGiftsSettings();
  return transaction(async (tx) => {
    const q = await tx.giftQuotation.findUnique({ where: { id }, include: { items: true, customer: { select: { name: true } } } });
    if (!q) throw notFound("Quotation");
    if (q.status !== "DRAFT") throw badRequest("Only a draft can be submitted.");
    const levels = await resolveStages(quotationStagesFor(settings.quotationApproval, q.items, q.discount), tx);
    const low = lowMarginCount(q.items, q.discount, settings.minMarginPct);
    if (levels.length) {
      await openApproval(tx, actor, { entityType: "GIFT_QUOTATION", entityId: id, docNo: `${q.no} rev ${q.revision}`, party: q.customer.name, action: "Price approval", reason: low ? `${low} line(s) below the ${settings.minMarginPct}% minimum margin after discount` : "Prices and terms before they go to the customer", levels });
      return tx.giftQuotation.update({ where: { id }, data: { status: "PENDING_APPROVAL", approvedBy: null } });
    }
    await recordApproval(tx, actor, { entityType: "GIFT_QUOTATION", entityId: id, action: "Price approval", decision: "DONE", reason: low ? "No approval stage is set up for these prices" : "Margins within policy" });
    return tx.giftQuotation.update({ where: { id }, data: { status: "APPROVED", approvedBy: "Policy" } });
  });
}

export const decisionSchema = z.object({ approve: z.boolean(), reason: optionalText });

export async function decideQuotation(id: string, input: z.infer<typeof decisionSchema>, actor: Actor) {
  if (!input.approve && !input.reason) throw badRequest("Give the reason for rejecting.");
  return transaction(async (tx) => {
    const q = await tx.giftQuotation.findUnique({ where: { id }, select: { status: true } });
    if (!q) throw notFound("Quotation");
    if (q.status !== "PENDING_APPROVAL") throw badRequest("This quotation is not waiting for approval.");
    const result = await decideApproval(tx, actor, { entityType: "GIFT_QUOTATION", entityId: id }, { ...input, action: "Price approval" });
    if (result === "PENDING") return { id, status: q.status };
    // A rejected approval sends the version back to draft so the prices can be changed.
    return tx.giftQuotation.update({ where: { id }, data: input.approve ? { status: "APPROVED", approvedBy: actor.name } : { status: "DRAFT" } });
  });
}

export async function sendQuotation(id: string, actor: Actor) {
  return transaction(async (tx) => {
    const q = await tx.giftQuotation.findUnique({ where: { id } });
    if (!q) throw notFound("Quotation");
    if (q.status === "DRAFT") throw badRequest("Submit the quotation for approval first.");
    if (q.status === "PENDING_APPROVAL") throw badRequest("This quotation is still waiting for approval.");
    if (q.status !== "APPROVED") throw badRequest("Only an approved quotation can be sent.");
    await tx.giftInquiry.update({ where: { id: q.inquiryId }, data: { status: "QUOTED" } });
    await recordApproval(tx, actor, { entityType: "GIFT_QUOTATION", entityId: id, action: SENT_EVENT, decision: "DONE" });
    return tx.giftQuotation.update({ where: { id }, data: { status: "SENT" } });
  });
}

const REVISABLE = ["PENDING_APPROVAL", "APPROVED", "SENT", "REJECTED", "EXPIRED"];

/** New revision (same number, revision + 1) as a draft; the old version is kept as Superseded. */
export async function reviseQuotation(id: string, actor: Actor) {
  return transaction(async (tx) => {
    const q = await tx.giftQuotation.findUnique({ where: { id }, include: { items: true, inquiry: { select: { companyId: true } } } });
    if (!q) throw notFound("Quotation");
    if (!REVISABLE.includes(q.status)) throw badRequest("A draft can be edited directly; accepted and superseded versions cannot be revised.");
    const latest = await tx.giftQuotation.findFirst({ where: { no: q.no }, orderBy: { revision: "desc" }, select: { revision: true } });
    if (latest && latest.revision !== q.revision) throw badRequest("A newer revision already exists.");
    await tx.giftQuotation.update({ where: { id }, data: { status: "SUPERSEDED" } });
    await cancelApproval(tx, { entityType: "GIFT_QUOTATION", entityId: id });
    const { id: _id, items, inquiry, createdAt: _c, updatedAt: _u, status: _s, approvedBy: _a, revision, ...rest } = q;
    const date = today();
    const { quotationValidityDays } = await getGiftsSettings(tx);
    return tx.giftQuotation.create({
      data: {
        ...rest,
        companyId: inquiry.companyId,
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
    const q = await tx.giftQuotation.findUnique({ where: { id }, select: { status: true, no: true, inquiry: { select: { ownerId: true } }, customer: { select: { name: true } } } });
    if (!q) throw notFound("Quotation");
    if (q.status !== "SENT") throw badRequest("Only a sent quotation can be marked as rejected by the customer.");
    await recordApproval(tx, actor, { entityType: "GIFT_QUOTATION", entityId: id, action: "Customer response", decision: "REJECTED", reason: input.reason });
    await notify(tx, actor, { users: [q.inquiry.ownerId] }, { type: "ORDER", title: `${q.customer.name} rejected quotation ${q.no}`, body: input.reason, href: `/gifts/quotations/${id}` });
    return tx.giftQuotation.update({ where: { id }, data: { status: "REJECTED" } });
  });
}

export const acceptSchema = z.object({
  customerPoNo: optionalText,
  customerPoDate: optionalDate,
  deliveryDate: optionalDate,
  billSubmissionDate: optionalDate,
  /** Left out: the customer's credit days. */
  creditDays: z.coerce.number().int().min(0).max(365).nullish(),
  deliveryAddress: optionalText,
  /** Quantity and price on the customer's PO, per quotation line (0 = not ordered). Left out: as quoted. */
  items: z.array(z.object({ id: uuid, qty: z.coerce.number().min(0), unitPrice: amount })).optional(),
});

/**
 * The quotation lines as the customer's PO confirms them. A PO that differs from the quotation
 * is recorded, and may not go under the minimum margin without the right to approve that.
 */
async function confirmedLines<T extends { id: string; description: string; qty: unknown; unitPrice: unknown; unitCost: unknown }>(
  tx: Tx,
  q: { id: string; discount: unknown; items: T[] },
  po: z.infer<typeof acceptSchema>["items"],
  actor: Actor,
) {
  if (po?.some((p) => !q.items.some((i) => i.id === p.id))) throw badRequest("A quotation line was not found; reload and try again.");
  const changes: string[] = [];
  const lines = q.items
    .map((item) => {
      const line = po?.find((p) => p.id === item.id);
      const [qty, unitPrice] = [line?.qty ?? num(item.qty), round2(line?.unitPrice ?? num(item.unitPrice))];
      if (qty !== num(item.qty) || unitPrice !== num(item.unitPrice)) changes.push(`${item.description}: ${num(item.qty)} × ${num(item.unitPrice)} → ${qty} × ${unitPrice}`);
      return { ...item, qty, unitPrice };
    })
    .filter((item) => item.qty > 0);
  if (lines.length === 0) throw badRequest("Enter the quantity the customer ordered.");
  if (changes.length === 0) return lines;
  if (num(q.discount) > round2(lines.reduce((t, i) => t + i.qty * i.unitPrice, 0))) throw badRequest("The agreed discount is more than the PO amount. Make a new revision instead.");
  // Under the minimum margin, whoever accepts must be able to sign every stage these prices need as a quotation.
  const settings = await getGiftsSettings(tx);
  if (lowMarginCount(lines, q.discount, settings.minMarginPct)) {
    await assertMaySign(tx, quotationStagesFor(settings.quotationApproval, lines, q.discount), actor, (who) => `The PO goes below the minimum margin and needs the approval of: ${who}. Make a new revision and submit it for approval.`);
  }
  await recordApproval(tx, actor, { entityType: "GIFT_QUOTATION", entityId: q.id, action: "PO differs from quotation", decision: "DONE", reason: changes.join("; ") });
  return lines;
}

/** Customer accepted this revision: it becomes a sales order (as on the customer's PO) and the inquiry is won. */
export async function acceptQuotation(id: string, input: z.infer<typeof acceptSchema>, actor: Actor) {
  return transaction(async (tx) => {
    const q = await tx.giftQuotation.findUnique({ where: { id }, include: { items: { orderBy: { lineNo: "asc" } }, order: true, inquiry: { select: { ownerId: true, ownerName: true } }, customer: { select: { name: true, deliveryAddress: true } } } });
    if (!q) throw notFound("Quotation");
    if (q.status !== "SENT") throw badRequest(q.status === "EXPIRED" ? "This quotation has expired; make a new revision." : "Only a sent quotation can be accepted.");
    if (q.order) throw badRequest(`Order ${q.order.no} already exists for this quotation.`);
    await assertNewPo(tx, q.customerId, input.customerPoNo);
    const date = today();
    const items = [];
    for (const item of await confirmedLines(tx, q, input.items, actor)) {
      const productId = await productFor(tx, item);
      if (!item.productId) {
        await tx.giftQuotationItem.update({ where: { id: item.id }, data: { productId } });
        if (item.inquiryItemId) await tx.giftInquiryItem.update({ where: { id: item.inquiryItemId }, data: { productId } });
      }
      items.push({ lineNo: item.lineNo, productId, description: item.description, qty: item.qty, unitPrice: item.unitPrice, estUnitCost: item.unitCost, estSampleCost: item.sampleCost });
    }
    await tx.giftQuotation.update({ where: { id }, data: { status: "ACCEPTED" } });
    await tx.giftInquiry.update({ where: { id: q.inquiryId }, data: { status: "WON" } });
    await recordApproval(tx, actor, { entityType: "GIFT_QUOTATION", entityId: id, action: "Customer response", decision: "APPROVED", reason: input.customerPoNo ? `Customer PO ${input.customerPoNo}` : null });
    const order = await tx.giftOrder.create({
      data: {
        no: await nextDocNo(tx, DOC.ORDER, date),
        date,
        customerId: q.customerId,
        companyId: q.companyId,
        inquiryId: q.inquiryId,
        quotationId: q.id,
        ownerId: q.inquiry.ownerId,
        ownerName: q.inquiry.ownerName,
        discount: q.discount,
        vatPct: q.vatPct,
        aitPct: q.aitPct,
        paymentTerms: q.paymentTerms,
        createdBy: actor.id,
        customerPoNo: input.customerPoNo,
        customerPoDate: input.customerPoDate,
        deliveryDate: input.deliveryDate,
        billSubmissionDate: input.billSubmissionDate,
        creditDays: input.creditDays,
        deliveryAddress: input.deliveryAddress ?? q.customer.deliveryAddress,
        items: { create: items },
      },
    });
    await notify(tx, actor, { users: [q.inquiry.ownerId], roles: ["BUSINESS_MANAGER", "GENERAL_MANAGER", "OWNER"] }, { type: "ORDER", title: `New order ${order.no} from ${q.customer.name}`, body: `Quotation ${q.no} was accepted. A manager has to release the order before work starts.`, href: `/gifts/orders/${order.id}` });
    return order;
  });
}
