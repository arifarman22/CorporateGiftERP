import { z } from "zod";
import { COMPANY_NAME, companyIdFor } from "@/features/masters/companies";
import { notify } from "@/features/notifications/server";
import type { Actor } from "@/lib/auth/actor";
import { badRequest, notFound } from "@/lib/api/errors";
import { DOC, nextDocNo } from "@/lib/doc-no";
import { costsFor, IMPORT_BASES, IMPORT_COSTS, type ImportCostId, importCostOf, landedPrice, supplierPrice } from "@/lib/import-costs";
import { num, round4 } from "@/lib/money";
import { ORDER_POS } from "@/lib/po-numbers";
import { db, transaction, type Tx } from "@/lib/prisma/client";
import { amount, dateField, optionalDate, optionalText, optionalUuid, positiveQty, requiredText, uuid } from "@/lib/validation";

/** Cost sheet components per unit (blueprint §04): purchase, customization, logistics, tax. */
export const COST_FIELDS = ["purchaseCost", "printingCost", "brandingCost", "packagingCost", "freightCost", "customsCost", "transportCost", "vatCost", "otherCost"] as const;
export type CostField = (typeof COST_FIELDS)[number];

export function unitCostOf(item: Record<CostField, unknown>): number {
  return round4(COST_FIELDS.reduce((t, f) => t + num(item[f]), 0));
}

const itemSchema = z.object({
  id: optionalUuid,
  productId: optionalUuid,
  description: requiredText("Item description"),
  specifications: optionalText,
  qty: positiveQty,
  brandingNotes: optionalText,
  // purchaseCost is set from the selected offers (or typed when there is no offer).
  purchaseCost: amount.default(0),
  printingCost: amount.default(0),
  brandingCost: amount.default(0),
  packagingCost: amount.default(0),
  freightCost: amount.default(0),
  customsCost: amount.default(0),
  transportCost: amount.default(0),
  vatCost: amount.default(0),
  otherCost: amount.default(0),
  /** VAT as % of the purchase price; "" = the VAT amount is typed. */
  purchaseVatPct: z.preprocess((v) => (v === "" || v === undefined ? null : v), z.union([z.null(), z.coerce.number().min(0).max(100)])),
});

export const inquirySchema = z.object({
  customerId: uuid,
  /** "Ordered By": one of our companies. Left out: the main one, or not changed. */
  companyId: optionalUuid,
  date: dateField,
  contactPerson: optionalText,
  ownerId: optionalUuid,
  dueDate: optionalDate,
  requiredBy: optionalDate,
  followUpDate: optionalDate,
  occasion: optionalText,
  budget: z.coerce.number().min(0).nullish(),
  notes: optionalText,
  items: z.array(itemSchema).min(1, "Add at least one item"),
});
export type InquiryInput = z.infer<typeof inquirySchema>;

const OPEN_STATUSES = ["NEW", "SOURCING", "QUOTED"] as const;

export async function listInquiries() {
  const rows = await db().giftInquiry.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      customer: { select: { id: true, name: true } },
      company: COMPANY_NAME,
      items: { select: { qty: true, specifications: true, ...Object.fromEntries(COST_FIELDS.map((f) => [f, true])) } },
      orders: ORDER_POS,
      _count: { select: { quotations: true, samples: true } },
    },
  });
  return rows.map(({ items, ...row }) => ({
    ...row,
    itemCount: items.length,
    estCost: items.reduce((t, i) => t + num(i.qty) * unitCostOf(i as never), 0),
    missingSpecs: items.filter((i) => !i.specifications).length,
  }));
}

export async function getInquiry(id: string) {
  const inquiry = await db().giftInquiry.findUnique({
    where: { id },
    include: {
      customer: { select: { id: true, code: true, name: true, contactPerson: true, phone: true } },
      company: COMPANY_NAME,
      items: {
        orderBy: { lineNo: "asc" },
        include: { offers: { orderBy: { createdAt: "asc" }, include: { supplier: { select: { id: true, name: true, code: true, type: true } } } } },
      },
      quotations: { orderBy: [{ no: "desc" }, { revision: "desc" }], select: { id: true, no: true, revision: true, date: true, status: true } },
      samples: { orderBy: { createdAt: "asc" }, include: { supplier: { select: { id: true, name: true } } } },
      orders: { select: { id: true, no: true, date: true, status: true } },
    },
  });
  if (!inquiry) throw notFound("Inquiry");
  return inquiry;
}

async function ownerName(ownerId: string | null) {
  if (!ownerId) return null;
  const user = await db().user.findUnique({ where: { id: ownerId }, select: { name: true } });
  return user?.name ?? null;
}

const vatOn = (purchaseCost: number, pct: unknown) => round4((purchaseCost * num(pct)) / 100);

function itemData(item: z.infer<typeof itemSchema>, lineNo: number) {
  const { id: _id, ...rest } = item;
  return { ...rest, vatCost: rest.purchaseVatPct === null ? rest.vatCost : vatOn(rest.purchaseCost, rest.purchaseVatPct), lineNo };
}

/**
 * Keeps an item's costs in step: the selected offers share the item's quantity (in the same
 * proportion when it changed), the purchase cost is their weighted price with the costs on top, and
 * VAT given as a percentage follows what the suppliers get (VAT at import is one of the costs on top).
 */
async function syncCosts(tx: Tx, itemId: string) {
  const item = await tx.giftInquiryItem.findUniqueOrThrow({ where: { id: itemId }, include: { offers: { where: { isSelected: true }, orderBy: { createdAt: "asc" } } } });
  const qty = num(item.qty);
  const allocated = item.offers.reduce((t, o) => t + num(o.allocatedQty), 0);
  let purchaseCost = num(item.purchaseCost);
  let vatBase = purchaseCost;
  if (allocated > 0) {
    const whole = Number.isInteger(qty) && item.offers.every((o) => Number.isInteger(num(o.allocatedQty)));
    let left = qty;
    let value = 0;
    let imported = 0;
    for (const [i, offer] of item.offers.entries()) {
      const share = (num(offer.allocatedQty) * qty) / allocated;
      const part = i === item.offers.length - 1 ? round4(left) : Math.min(left, whole ? Math.round(share) : Math.round(share * 1000) / 1000);
      left -= part;
      value += part * landedPrice(offer);
      imported += part * num(offer.importCost);
      if (part !== num(offer.allocatedQty)) await tx.giftSupplierOffer.update({ where: { id: offer.id }, data: part > 0 ? { allocatedQty: part } : { isSelected: false, allocatedQty: null } });
    }
    purchaseCost = round4(value / qty);
    vatBase = round4((value - imported) / qty);
  }
  return tx.giftInquiryItem.update({ where: { id: itemId }, data: { purchaseCost, ...(item.purchaseVatPct === null ? {} : { vatCost: vatOn(vatBase, item.purchaseVatPct) }) } });
}

function notifyAssigned(tx: Tx, actor: Actor, inquiry: { id: string; no: string; ownerId: string | null; customer: { name: string } }) {
  return notify(tx, actor, { users: [inquiry.ownerId] }, { type: "ASSIGNED", title: `Inquiry ${inquiry.no} is assigned to you`, body: `${inquiry.customer.name} · by ${actor.name}`, href: `/gifts/inquiries/${inquiry.id}` });
}

export async function createInquiry(input: InquiryInput, actor: Actor) {
  const owner = input.ownerId ?? actor.id;
  const name = await ownerName(owner);
  return transaction(async (tx) => {
    const no = await nextDocNo(tx, DOC.INQUIRY, input.date);
    const { items, ...header } = input;
    const inquiry = await tx.giftInquiry.create({
      data: { ...header, companyId: await companyIdFor(input.companyId, tx), ownerId: owner, ownerName: name, no, createdBy: actor.id, items: { create: items.map((item, i) => itemData(item, i + 1)) } },
      include: { customer: { select: { name: true } } },
    });
    await notifyAssigned(tx, actor, inquiry);
    return inquiry;
  });
}

/** Header and items (add, change, remove). Won and lost inquiries are read-only. */
export async function updateInquiry(id: string, input: InquiryInput, actor: Actor) {
  const name = await ownerName(input.ownerId);
  return transaction(async (tx) => {
    const current = await tx.giftInquiry.findUnique({ where: { id }, select: { status: true, ownerId: true, companyId: true, items: { select: { id: true } } } });
    if (!current) throw notFound("Inquiry");
    if (!(OPEN_STATUSES as readonly string[]).includes(current.status)) throw badRequest("This inquiry is closed and can no longer be changed.");

    const { items, ...header } = input;
    const companyId = input.companyId && input.companyId !== current.companyId ? await companyIdFor(input.companyId, tx) : current.companyId;
    // Quotations that went out keep their company; a new revision takes the new one.
    if (companyId !== current.companyId) await tx.giftQuotation.updateMany({ where: { inquiryId: id, status: "DRAFT" }, data: { companyId } });
    const keep = new Set(items.map((i) => i.id).filter(Boolean) as string[]);
    const known = new Set(current.items.map((i) => i.id));
    await tx.giftInquiryItem.deleteMany({ where: { inquiryId: id, id: { notIn: [...keep] } } });
    for (const [index, item] of items.entries()) {
      const data = itemData(item, index + 1);
      if (item.id && known.has(item.id)) {
        // The purchase cost of a line with selected offers comes from the offers.
        const selected = await tx.giftSupplierOffer.count({ where: { itemId: item.id, isSelected: true } });
        const { purchaseCost, ...rest } = data;
        await tx.giftInquiryItem.update({ where: { id: item.id }, data: selected ? rest : { ...rest, purchaseCost } });
        await syncCosts(tx, item.id);
      } else {
        await tx.giftInquiryItem.create({ data: { ...data, inquiryId: id } });
      }
    }
    const inquiry = await tx.giftInquiry.update({ where: { id }, data: { ...header, companyId, ownerName: name ?? undefined }, include: { customer: { select: { name: true } } } });
    if (inquiry.ownerId !== current.ownerId) await notifyAssigned(tx, actor, inquiry);
    return inquiry;
  });
}

export const inquiryStatusSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("LOST"), reason: requiredText("Reason") }),
  z.object({ status: z.literal("NEW") }),
]);

export async function setInquiryStatus(id: string, input: z.infer<typeof inquiryStatusSchema>) {
  const inquiry = await db().giftInquiry.findUnique({ where: { id }, select: { status: true } });
  if (!inquiry) throw notFound("Inquiry");
  if (inquiry.status === "WON") throw badRequest("This inquiry already has an order.");
  if (input.status === "LOST") return db().giftInquiry.update({ where: { id }, data: { status: "LOST", lostReason: input.reason } });
  if (inquiry.status !== "LOST") throw badRequest("Only a lost inquiry can be reopened.");
  return db().giftInquiry.update({ where: { id }, data: { status: "NEW", lostReason: null } });
}

// ─── Sourcing: supplier offers per item (blueprint §03) ──────────────────────

const importCostsSchema = z
  .object({ qty: positiveQty, lines: z.array(z.object({ id: z.enum(IMPORT_COSTS.map((c) => c.id) as [ImportCostId, ...ImportCostId[]]), value: amount, basis: z.enum(IMPORT_BASES), usdRate: z.coerce.number().positive("Enter the rate of the USD").optional() })).max(IMPORT_COSTS.length) })
  // Freight is in USD; every other cost is in BDT.
  .transform((c) => ({ ...c, lines: c.lines.filter((l) => l.value > 0).map((l) => ({ ...l, usdRate: l.id === "freight" ? l.usdRate : undefined })) }))
  .refine((c) => c.lines.every((l) => l.id !== "freight" || (l.usdRate && l.basis !== "PERCENT")), "Enter the freight in USD, with the rate of the USD.");

export const offerSchema = z.object({
  supplierId: uuid,
  offerDate: optionalDate,
  unitPrice: amount,
  currency: z.string().trim().length(3).toUpperCase().default("BDT"),
  exchangeRate: z.coerce.number().positive("Enter the rate to BDT").default(1),
  moq: z.coerce.number().min(0).nullish(),
  leadTimeDays: z.coerce.number().int().min(0).nullish(),
  validUntil: optionalDate,
  quality: z.coerce.number().int().min(1).max(5).nullish(),
  terms: optionalText,
  notes: optionalText,
  /** Printing, branding, packaging, transport; for imported suppliers also freight, duty, tax … */
  importCosts: importCostsSchema.nullish(),
});

/**
 * New offers never overwrite earlier ones; an inquiry receiving its first offer moves to Sourcing.
 * The costs on top raise the price per piece that is compared and quoted; those of bringing goods in
 * are kept for imported suppliers only.
 */
export async function addOffer(itemId: string, { importCosts, ...input }: z.infer<typeof offerSchema>) {
  return transaction(async (tx) => {
    const item = await tx.giftInquiryItem.findUnique({ where: { id: itemId }, select: { inquiryId: true, inquiry: { select: { status: true } } } });
    if (!item) throw notFound("Inquiry item");
    if (!(OPEN_STATUSES as readonly string[]).includes(item.inquiry.status)) throw badRequest("This inquiry is closed.");
    if (item.inquiry.status === "NEW") await tx.giftInquiry.update({ where: { id: item.inquiryId }, data: { status: "SOURCING" } });
    const supplier = await tx.supplier.findUnique({ where: { id: input.supplierId }, select: { type: true } });
    if (!supplier) throw notFound("Supplier");
    const allowed = new Set<ImportCostId>(costsFor(supplier.type === "IMPORTED").map((c) => c.id));
    const lines = importCosts?.lines.filter((l) => allowed.has(l.id)) ?? [];
    const costs = importCosts && lines.length ? { ...importCosts, lines } : null;
    return tx.giftSupplierOffer.create({ data: { ...input, itemId, importCosts: costs ?? undefined, importCost: importCostOf(costs, supplierPrice(input)) } });
  });
}

export async function deleteOffer(offerId: string) {
  const offer = await db().giftSupplierOffer.findUnique({ where: { id: offerId }, select: { isSelected: true } });
  if (!offer) throw notFound("Supplier offer");
  if (offer.isSelected) throw badRequest("Unselect this offer before removing it.");
  return db().giftSupplierOffer.delete({ where: { id: offerId } });
}

export const selectionSchema = z.object({
  /** Offers chosen for the line and the quantity from each (split between suppliers). */
  selections: z.array(z.object({ offerId: uuid, qty: positiveQty })),
  reason: optionalText,
});

/**
 * Selects one or more offers for an item, splitting its quantity between suppliers.
 * The item's purchase cost becomes the quantity-weighted BDT price. Choosing a dearer offer
 * than the cheapest valid one, or less than the quantity its price starts from (MOQ), needs a
 * reason (blueprint §03). Prices go to the product's
 * supplier price history.
 */
export async function selectOffers(itemId: string, input: z.infer<typeof selectionSchema>) {
  return transaction(async (tx) => {
    const item = await tx.giftInquiryItem.findUnique({ where: { id: itemId }, include: { offers: true } });
    if (!item) throw notFound("Inquiry item");
    const byId = new Map(item.offers.map((o) => [o.id, o]));
    const chosen = input.selections.map((s) => {
      const offer = byId.get(s.offerId);
      if (!offer) throw badRequest("An offer does not belong to this item.");
      return { offer, qty: s.qty };
    });
    if (chosen.length > 0) {
      const totalQty = chosen.reduce((t, c) => t + c.qty, 0);
      if (Math.abs(totalQty - num(item.qty)) > 1e-6) throw badRequest(`The split quantities add up to ${totalQty}; the item needs ${num(item.qty)}.`);
      const today = new Date(new Date().toISOString().slice(0, 10));
      const valid = item.offers.filter((o) => !o.validUntil || o.validUntil >= today);
      // A price that starts above the needed quantity is not one we could buy at.
      const usable = valid.filter((o) => num(o.moq) <= num(item.qty));
      const cheapest = usable.length ? Math.min(...usable.map(landedPrice)) : Infinity;
      const dearer = chosen.some((c) => landedPrice(c.offer) > cheapest + 1e-6);
      if (dearer && !input.reason) throw badRequest("A cheaper valid offer exists. Give the reason for this choice.");
      const short = chosen.find((c) => c.qty < num(c.offer.moq));
      if (short && !input.reason) throw badRequest(`One price starts from ${num(short.offer.moq)} pieces, but only ${short.qty} are bought from that supplier. Give the reason for this choice.`);
    }
    await tx.giftSupplierOffer.updateMany({ where: { itemId }, data: { isSelected: false, allocatedQty: null } });
    for (const c of chosen) {
      await tx.giftSupplierOffer.update({ where: { id: c.offer.id }, data: { isSelected: true, allocatedQty: c.qty } });
      if (item.productId) {
        await tx.productSupplierPrice.create({
          data: {
            productId: item.productId,
            supplierId: c.offer.supplierId,
            price: c.offer.unitPrice,
            currency: c.offer.currency,
            exchangeRate: c.offer.exchangeRate,
            minQty: c.offer.moq,
            leadTimeDays: c.offer.leadTimeDays,
            validUntil: c.offer.validUntil,
            notes: "From inquiry sourcing",
          },
        });
      }
    }
    await tx.giftInquiryItem.update({ where: { id: itemId }, data: { selectionReason: chosen.length ? input.reason : null } });
    return syncCosts(tx, itemId);
  });
}
