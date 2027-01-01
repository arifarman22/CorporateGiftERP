import { z } from "zod";
import type { Business } from "@/generated/prisma/client";
import { getGiftsSettings } from "@/features/admin/settings";
import { assertReleased } from "@/lib/order-release";
import { approvalOf, cancelApproval, decideApproval, openApproval, type ReleaseStage, resolveStages } from "@/features/approvals/server";
import { COMPANY_NAME, COMPANY_PRINT, companyIdFor } from "@/features/masters/companies";
import { notify } from "@/features/notifications/server";
import { ACC, moneyAccount, post, versionedId } from "@/lib/accounting";
import { AppError, badRequest, notFound } from "@/lib/api/errors";
import { purchaseStagesFor } from "@/lib/approval-levels";
import type { Actor } from "@/lib/auth/actor";
import { DOC, nextDocNo } from "@/lib/doc-no";
import { ORDER_PO } from "@/lib/po-numbers";
import type { RoleName } from "@/lib/permissions";
import { formatMoney, num, round2, round4 } from "@/lib/money";
import { landedFactor, landedUnitCost, poTotals } from "@/lib/po-total";
import { db, transaction, type Tx } from "@/lib/prisma/client";
import { reserve, stockIn } from "@/lib/stock";
import { amount, dateField, optionalDate, optionalText, optionalUuid, positiveQty, requiredText, uuid } from "@/lib/validation";

export const PAYMENT_METHODS = ["CASH", "BANK", "MOBILE_BANKING", "CHEQUE"] as const;

/** What the paper says besides the goods. */
export const poTermsSchema = z.object({
  prNo: optionalText,
  prDate: optionalDate,
  deliveryPlace: optionalText,
  partialDelivery: optionalText,
  paymentTerms: optionalText,
  tolerance: optionalText,
  taxTerms: optionalText,
  otherCondition: optionalText,
  cc: optionalText,
  vatPct: z.coerce.number().min(0).max(100).default(0),
  discount: amount.default(0),
  transportCharge: amount.default(0),
});
export type PoTermsInput = z.infer<typeof poTermsSchema>;

export const poSchema = poTermsSchema.extend({
  supplierId: uuid,
  date: dateField,
  expectedDate: optionalDate,
  /** Our company that buys. For a sales order always its own; left out: the main one. */
  companyId: optionalUuid,
  giftOrderId: optionalUuid,
  notes: optionalText,
  items: z
    .array(z.object({ productId: uuid, description: requiredText("Description"), qty: positiveQty, unitCost: amount, giftOrderItemId: optionalUuid }))
    .min(1, "Add at least one item"),
});
/** Left out: no VAT, discount or transport, and the usual conditions. */
export type PoInput = Omit<z.infer<typeof poSchema>, keyof PoTermsInput> & Partial<PoTermsInput>;

const valueOf = (rows: { qty: unknown; unitCost: unknown }[]) => round2(rows.reduce((t, r) => t + num(r.qty) * num(r.unitCost), 0));
const assertTotal = (po: Parameters<typeof poTotals>[0]) => {
  const { grand } = poTotals(po);
  if (grand < 0) throw badRequest("The discount is more than the purchase order.");
  return grand;
};

export async function listPurchaseOrders(business?: Business) {
  const rows = await db().purchaseOrder.findMany({
    where: { business },
    orderBy: { createdAt: "desc" },
    include: {
      supplier: { select: { id: true, name: true } },
      company: COMPANY_NAME,
      giftOrder: { select: { id: true, no: true, customerPoNo: true } },
      items: { select: { qty: true, unitCost: true, receiptItems: { select: { qty: true, unitCost: true } } } },
      payments: { select: { amount: true } },
    },
  });
  return rows.map(({ items, payments, ...po }) => {
    const ordered = items.reduce((t, i) => t + num(i.qty), 0);
    const received = items.reduce((t, i) => t + i.receiptItems.reduce((s, r) => s + num(r.qty), 0), 0);
    const paid = round2(payments.reduce((t, p) => t + num(p.amount), 0));
    return { ...po, total: poTotals({ ...po, items }).grand, paid, due: round2(valueOf(items.flatMap((i) => i.receiptItems)) - paid), receivedPct: ordered ? Math.round((received / ordered) * 100) : 0 };
  });
}

export async function getPurchaseOrder(id: string) {
  const po = await db().purchaseOrder.findUnique({
    where: { id },
    include: {
      supplier: true,
      company: COMPANY_PRINT,
      giftOrder: { select: { id: true, no: true, date: true, customer: { select: { name: true } } } },
      items: {
        orderBy: { lineNo: "asc" },
        include: { receiptItems: { select: { qty: true, rejectedQty: true, damagedQty: true } }, giftOrderItem: { select: { id: true, description: true } }, product: { select: { sku: true, unit: true } } },
      },
      receipts: { orderBy: { date: "asc" }, include: { warehouse: { select: { name: true } }, items: { select: { qty: true, rejectedQty: true, damagedQty: true, unitCost: true } } } },
      payments: { orderBy: { date: "asc" }, include: { account: { select: { code: true, name: true } } } },
    },
  });
  if (!po) throw notFound("Purchase order");
  const [approvals, approval] = await Promise.all([db().approvalEvent.findMany({ where: { entityType: "PURCHASE_ORDER", entityId: id }, orderBy: { at: "asc" } }), approvalOf({ entityType: "PURCHASE_ORDER", entityId: id })]);
  const items = po.items.map(({ receiptItems, ...item }) => {
    const receivedQty = receiptItems.reduce((t, r) => t + num(r.qty), 0);
    return {
      ...item,
      /** With its share of VAT, discount and transport. */
      landedCost: landedUnitCost(po, item.unitCost),
      receivedQty,
      rejectedQty: receiptItems.reduce((t, r) => t + num(r.rejectedQty), 0),
      damagedQty: receiptItems.reduce((t, r) => t + num(r.damagedQty), 0),
      outstandingQty: round4(Math.max(0, num(item.qty) - receivedQty)),
      /** Came on top of the order. */
      extraQty: round4(Math.max(0, receivedQty - num(item.qty))),
    };
  });
  const receivedValue = round2(po.receipts.reduce((t, r) => t + r.items.reduce((s, i) => s + num(i.qty) * num(i.unitCost), 0), 0));
  const paid = round2(po.payments.reduce((t, p) => t + num(p.amount), 0));
  return { ...po, items, approvals, approval, total: poTotals(po).grand, receivedValue, paid };
}

/**
 * Creates a PO in the caller's transaction (also used by Corporate Gifts orders). When the
 * stages in Settings apply to its amount, the person who gives it releases it first, then the
 * stages sign it in turn; only then goods can be received. A PO drafted by the system
 * (`drafted`) always waits for the release by purchasing.
 */
export async function createPurchaseOrderTx(tx: Tx, input: PoInput, actor: Actor, drafted = false) {
  let companyId: string;
  if (input.giftOrderId) {
    const order = await tx.giftOrder.findUnique({ where: { id: input.giftOrderId }, select: { releasedAt: true, companyId: true } });
    if (!order) throw notFound("Order");
    assertReleased(order);
    companyId = order.companyId;
  } else companyId = await companyIdFor(input.companyId, tx);
  const { items, supplierId, date, giftOrderId, expectedDate, notes, companyId: _company, ...terms } = input;
  void _company;
  const total = assertTotal(input);
  const levels = await approvalLevels(tx, total, actor, drafted);
  const po = await tx.purchaseOrder.create({
    data: {
      ...terms,
      no: await nextDocNo(tx, DOC.PURCHASE_ORDER, date),
      business: "CORPORATE_GIFTS",
      date,
      supplierId,
      companyId,
      giftOrderId,
      expectedDate,
      notes,
      status: levels.length ? "PENDING_APPROVAL" : "ORDERED",
      createdBy: actor.id,
      items: { create: items.map((item, i) => ({ ...item, lineNo: i + 1 })) },
    },
    include: { supplier: { select: { name: true } } },
  });
  await askApproval(tx, actor, po, total, levels);
  return po;
}

/** The release by whoever gives it, then the stages of Settings for this total. Empty: no approval needed. */
async function approvalLevels(tx: Tx, total: number, actor: Actor, drafted: boolean) {
  const stages = await resolveStages(purchaseStagesFor((await getGiftsSettings(tx)).poApproval, total), tx);
  const release: ReleaseStage = { name: "Release", role: drafted ? "PROCUREMENT_OFFICER" : (actor.role as RoleName), userId: drafted ? null : actor.id, userName: drafted ? null : actor.name, limit: null, release: true };
  return stages.length || drafted ? [release, ...stages] : [];
}

async function askApproval(tx: Tx, actor: Actor, po: { id: string; no: string; supplier: { name: string } }, total: number, levels: ReleaseStage[]) {
  if (levels.length) await openApproval(tx, actor, { entityType: "PURCHASE_ORDER", entityId: po.id, docNo: po.no, party: po.supplier.name, action: "Purchase value", reason: `Total ${formatMoney(total)}`, levels });
}

export const poDetailsSchema = poTermsSchema.extend({ expectedDate: optionalDate, notes: optionalText, items: z.array(z.object({ id: uuid, spec: optionalText, packSize: optionalText })).default([]) });

/**
 * Changes what the paper says. The amounts can change until goods are received; a new total goes
 * through the approval again.
 */
export function updatePoDetails(id: string, { items, ...data }: z.infer<typeof poDetailsSchema>, actor: Actor) {
  return transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "PurchaseOrder" WHERE "id" = ${id} FOR UPDATE`;
    const po = await tx.purchaseOrder.findUnique({ where: { id }, include: { items: true, supplier: { select: { name: true } }, _count: { select: { receipts: true } } } });
    if (!po) throw notFound("Purchase order");
    if (po.status === "CANCELLED") throw badRequest("This purchase order is cancelled.");
    const total = assertTotal({ ...data, items: po.items });
    const changed = num(po.vatPct) !== data.vatPct || num(po.discount) !== data.discount || num(po.transportCharge) !== data.transportCharge;
    if (changed && po._count.receipts > 0) throw badRequest("Goods were already received on this order; its VAT, discount and transport cannot change.");
    for (const { id: itemId, ...item } of items) await tx.purchaseOrderItem.updateMany({ where: { id: itemId, poId: id }, data: item });
    if (!changed) return tx.purchaseOrder.update({ where: { id }, data });
    const subject = { entityType: "PURCHASE_ORDER" as const, entityId: id };
    // Drafted by the system and not released yet: purchasing still has to release it.
    const drafted = !!(await tx.approvalStep.findFirst({ where: { request: { ...subject, status: "PENDING" }, release: true, userId: null, status: "PENDING" }, select: { id: true } }));
    const levels = await approvalLevels(tx, total, actor, drafted);
    await cancelApproval(tx, subject);
    await askApproval(tx, actor, po, total, levels);
    return tx.purchaseOrder.update({ where: { id }, data: { ...data, status: levels.length ? "PENDING_APPROVAL" : "ORDERED", approvedBy: null } });
  });
}

export function createPurchaseOrder(input: PoInput, actor: Actor) {
  return transaction((tx) => createPurchaseOrderTx(tx, input, actor));
}

export const poDecisionSchema = z.object({ approve: z.boolean(), reason: optionalText });

export function decidePurchaseOrder(id: string, input: z.infer<typeof poDecisionSchema>, actor: Actor) {
  if (!input.approve && !input.reason) throw badRequest("Give the reason for rejecting.");
  return transaction(async (tx) => {
    const po = await tx.purchaseOrder.findUnique({ where: { id }, select: { status: true } });
    if (!po) throw notFound("Purchase order");
    if (po.status !== "PENDING_APPROVAL") throw badRequest("This purchase order is not waiting for approval.");
    const result = await decideApproval(tx, actor, { entityType: "PURCHASE_ORDER", entityId: id }, { ...input, action: "Purchase value" });
    if (result === "PENDING") return { id, status: po.status };
    return tx.purchaseOrder.update({
      where: { id },
      data: input.approve ? { status: "ORDERED", approvedBy: actor.name } : { status: "CANCELLED", cancelReason: `Not approved: ${input.reason}` },
    });
  });
}

export const cancelSchema = z.object({ reason: requiredText("Reason") });

export function cancelPurchaseOrder(id: string, reason: string) {
  return transaction(async (tx) => {
    const po = await tx.purchaseOrder.findUnique({ where: { id }, include: { _count: { select: { receipts: true } } } });
    if (!po) throw notFound("Purchase order");
    if (po._count.receipts > 0) throw badRequest("Goods were already received on this order; it cannot be cancelled.");
    await cancelApproval(tx, { entityType: "PURCHASE_ORDER", entityId: id });
    return tx.purchaseOrder.update({ where: { id }, data: { status: "CANCELLED", cancelReason: reason } });
  });
}

export const receiveSchema = z.object({
  date: dateField,
  warehouseId: uuid,
  supplierRef: optionalText,
  notes: optionalText,
  items: z
    .array(
      z.object({
        poItemId: uuid,
        qty: z.coerce.number().min(0),
        rejectedQty: z.coerce.number().min(0).default(0),
        damagedQty: z.coerce.number().min(0).default(0),
        unitCost: amount.optional(),
        /** More came than was ordered, and the supplier does not charge for the extra. */
        extraFree: z.boolean().default(false),
      }),
    )
    .min(1),
});

/**
 * Goods receipt (partial, or more than was ordered). Accepted goods go into stock at the PO cost with its share of
 * VAT, discount and transport (or a corrected landed cost) and are owed to the supplier: Dr Inventory, Cr Accounts payable. Rejected and
 * damaged quantities are recorded but not stocked and stay outstanding on the PO. Goods bought
 * for a gift order line are reserved for that line.
 */
export function receiveGoods(poId: string, input: z.infer<typeof receiveSchema>, actor: Actor) {
  return transaction(async (tx) => {
    const po = await tx.purchaseOrder.findUnique({ where: { id: poId }, include: { items: { include: { receiptItems: { select: { qty: true } } } }, giftOrder: { select: { id: true, no: true, ownerId: true } } } });
    if (!po) throw notFound("Purchase order");
    if (po.status === "PENDING_APPROVAL") throw badRequest("This purchase order is waiting for approval.");
    if (po.status === "CANCELLED" || po.status === "RECEIVED") throw badRequest("Nothing is left to receive on this order.");
    const byId = new Map(po.items.map((i) => [i.id, i]));
    const lines = input.items.filter((l) => l.qty > 0 || l.rejectedQty > 0 || l.damagedQty > 0);
    if (lines.length === 0) throw badRequest("Enter the quantity received.");

    const no = await nextDocNo(tx, DOC.GOODS_RECEIPT, input.date);
    const receipt = await tx.goodsReceipt.create({ data: { no, date: input.date, poId, warehouseId: input.warehouseId, supplierRef: input.supplierRef, notes: input.notes, createdBy: actor.id } });
    let value = 0;
    let extraQty = 0;
    for (const line of lines) {
      const item = byId.get(line.poItemId);
      if (!item) throw badRequest("A line does not belong to this purchase order.");
      const open = num(item.qty) - item.receiptItems.reduce((t, r) => t + num(r.qty), 0);
      const unitCost = line.unitCost ?? landedUnitCost(po, item.unitCost);
      // Free extra pieces come into stock at no cost, apart from the ones that are paid for.
      const extra = round4(Math.max(0, line.qty - Math.max(0, open)));
      const free = line.extraFree ? extra : 0;
      extraQty += extra;
      const charged = round4(line.qty - free);
      const into = (qty: number, cost: number) => stockIn(tx, { date: input.date, productId: item.productId, warehouseId: input.warehouseId, qty, unitCost: cost, business: po.business, sourceType: "GOODS_RECEIPT", sourceId: receipt.id, sourceNo: no });
      if (charged > 0 || line.rejectedQty > 0 || line.damagedQty > 0) await tx.goodsReceiptItem.create({ data: { receiptId: receipt.id, poItemId: item.id, qty: charged, rejectedQty: line.rejectedQty, damagedQty: line.damagedQty, unitCost } });
      if (free > 0) await tx.goodsReceiptItem.create({ data: { receiptId: receipt.id, poItemId: item.id, qty: free, unitCost: 0 } });
      if (line.qty > 0) {
        await into(charged, unitCost);
        await into(free, 0);
        if (item.giftOrderItemId) await reserve(tx, { orderItemId: item.giftOrderItemId, productId: item.productId, warehouseId: input.warehouseId, qty: line.qty, label: item.description });
      }
      value += charged * unitCost;
      item.receiptItems.push({ qty: line.qty as never });
    }
    await post(tx, {
      date: input.date,
      business: po.business,
      companyId: po.companyId,
      memo: `Goods received ${no} against ${po.no}`,
      sourceType: "GOODS_RECEIPT",
      sourceId: receipt.id,
      sourceNo: no,
      createdBy: actor.id,
      lines: [
        { account: ACC.INVENTORY, debit: round2(value) },
        { account: ACC.PAYABLE, credit: round2(value), partyType: "SUPPLIER", partyId: po.supplierId },
      ],
    });
    const fully = po.items.every((i) => i.receiptItems.reduce((t, r) => t + num(r.qty), 0) + 1e-9 >= num(i.qty));
    await tx.purchaseOrder.update({ where: { id: poId }, data: { status: fully ? "RECEIVED" : "PARTIALLY_RECEIVED" } });
    const refused = lines.reduce((t, l) => t + l.rejectedQty + l.damagedQty, 0);
    const body = `${fully ? "All goods received" : "Part of the goods received"}${refused ? `, ${refused} rejected or damaged` : ""}${extraQty ? `, ${round4(extraQty)} more than ordered` : ""} (${no})`;
    await notify(tx, actor, { users: [po.createdBy] }, { type: "PURCHASE", title: `Goods received on ${po.no}`, body, href: `/purchase/orders/${po.id}` });
    if (po.giftOrder && po.giftOrder.ownerId !== po.createdBy) {
      await notify(tx, actor, { users: [po.giftOrder.ownerId] }, { type: "PURCHASE", title: `Goods received for order ${po.giftOrder.no}`, body, href: `/gifts/orders/${po.giftOrder.id}` });
    }
    return receipt;
  });
}

export function listGoodsReceipts(business?: Business) {
  return db().goodsReceipt.findMany({
    where: { po: { business } },
    orderBy: { createdAt: "desc" },
    include: {
      po: { select: { id: true, no: true, giftOrder: ORDER_PO, supplier: { select: { name: true } } } },
      warehouse: { select: { name: true } },
      items: { select: { qty: true, rejectedQty: true, damagedQty: true, unitCost: true } },
    },
  });
}

// ─── Supplier payments ───────────────────────────────────────────────────────

/**
 * What can still be paid. On a PO: its value (or what was received, if that cost more) less what
 * was paid on it. Otherwise everything owed to the supplier plus the open value of its POs.
 */
export async function payableLeft(tx: Tx, supplierId: string, poId: string | null, exceptPaymentId?: string) {
  const charges = { vatPct: true, discount: true, transportCharge: true, items: { select: { qty: true, unitCost: true, receiptItems: { select: { qty: true, unitCost: true } } } } };
  const open = (po: Omit<Parameters<typeof poTotals>[0], "items"> & { items: { qty: unknown; unitCost: unknown; receiptItems: { qty: unknown }[] }[] }) => landedFactor(po) * po.items.reduce((t, i) => t + Math.max(0, num(i.qty) - i.receiptItems.reduce((s, r) => s + num(r.qty), 0)) * num(i.unitCost), 0);
  if (poId) {
    const po = await tx.purchaseOrder.findUnique({ where: { id: poId }, select: { no: true, supplierId: true, status: true, ...charges, payments: { where: { id: { not: exceptPaymentId } }, select: { amount: true } } } });
    if (!po || po.supplierId !== supplierId) throw badRequest("This purchase order does not belong to the supplier.");
    const cost = round2(valueOf(po.items.flatMap((i) => i.receiptItems)) + (po.status === "CANCELLED" ? 0 : open(po)));
    const paid = round2(po.payments.reduce((t, p) => t + num(p.amount), 0));
    return { what: `purchase order ${po.no}`, cost, paid, left: Math.max(0, round2(cost - paid)) };
  }
  const payable = { account: { code: ACC.PAYABLE }, partyType: "SUPPLIER", partyId: supplierId };
  const isPayment = { entry: { sourceType: { startsWith: "SUPPLIER_PAYMENT" } } };
  const net = async (where: object) => {
    const { _sum } = await tx.journalLine.aggregate({ where: { ...payable, ...where }, _sum: { debit: true, credit: true } });
    return num(_sum.debit) - num(_sum.credit);
  };
  const [all, payments, pos, except] = await Promise.all([
    net({}),
    // With the entries that take a corrected payment back.
    net(isPayment),
    tx.purchaseOrder.findMany({ where: { supplierId, status: { in: ["ORDERED", "PARTIALLY_RECEIVED"] } }, select: charges }),
    exceptPaymentId ? tx.supplierPayment.findUnique({ where: { id: exceptPaymentId }, select: { amount: true } }) : null,
  ]);
  const paid = round2(payments - num(except?.amount));
  const cost = round2(payments - all + pos.reduce((t, p) => t + open(p), 0));
  return { what: "this supplier", cost, paid, left: Math.max(0, round2(cost - paid)) };
}

/** Paying more than is left needs a clear yes: the screen asks and sends `confirmExtra`. Returns the extra. */
export async function checkExtra(tx: Tx, input: { supplierId: string; poId: string | null; amount: number; confirmExtra: boolean }, exceptPaymentId?: string) {
  const { what, cost, paid, left } = await payableLeft(tx, input.supplierId, input.poId, exceptPaymentId);
  const extra = round2(input.amount - left);
  if (extra <= 0.009) return 0;
  if (!input.confirmExtra) {
    const already = paid > 0 ? `You have already paid ${formatMoney(paid)} of ${formatMoney(cost)} for ${what}.` : `Only ${formatMoney(cost)} is owed for ${what}.`;
    throw new AppError(409, "CONFLICT", `${already} ${left > 0 ? `${formatMoney(left)} is left to pay, so ${formatMoney(extra)} of this` : "This whole amount"} is an extra payment.`, { extraPayment: extra, cost, paid, left });
  }
  return extra;
}

export const supplierPaymentSchema = z.object({
  supplierId: uuid,
  date: dateField,
  amount: z.coerce.number().positive("Enter the amount"),
  method: z.enum(PAYMENT_METHODS),
  /** Account the money leaves. Left out: the usual one of the method. */
  accountId: optionalUuid,
  reference: optionalText,
  poId: optionalUuid,
  /** Our company that pays. With a PO it is that of the PO. */
  companyId: optionalUuid,
  notes: optionalText,
  /** The user was told that this is more than is owed and pays it anyway. */
  confirmExtra: z.boolean().default(false),
});

/** Pays a supplier: Dr Accounts payable, Cr Cash / Bank. */
export function createSupplierPayment(input: z.infer<typeof supplierPaymentSchema>, actor: Actor) {
  return transaction(async (tx) => {
    // Two payments at the same moment must not both count as the last one owed.
    await tx.$queryRaw`SELECT "id" FROM "Supplier" WHERE "id" = ${input.supplierId} FOR UPDATE`;
    const { confirmExtra: _c, ...data } = input;
    const extra = await checkExtra(tx, input);
    const account = await moneyAccount(tx, input.accountId, input.method);
    const no = await nextDocNo(tx, DOC.SUPPLIER_PAYMENT, input.date);
    const po = input.poId ? await tx.purchaseOrder.findUnique({ where: { id: input.poId }, select: { companyId: true } }) : null;
    const companyId = po?.companyId ?? (await companyIdFor(input.companyId, tx));
    const payment = await tx.supplierPayment.create({ data: { ...data, companyId, accountId: account.id, extra, no, business: "CORPORATE_GIFTS", createdBy: actor.id } });
    await postSupplierPayment(tx, payment, account.code, actor);
    return payment;
  });
}

export function postSupplierPayment(tx: Tx, payment: { id: string; no: string; version: number; date: Date; business: Business; companyId: string | null; supplierId: string; amount: unknown; reference: string | null }, accountCode: string, actor: Actor) {
  return post(tx, {
    date: payment.date,
    business: payment.business,
    companyId: payment.companyId,
    memo: `Payment ${payment.no} to supplier${payment.version > 1 ? ` corrected (${payment.version - 1})` : ""}${payment.reference ? ` (${payment.reference})` : ""}`,
    sourceType: "SUPPLIER_PAYMENT",
    sourceId: versionedId(payment),
    sourceNo: payment.no,
    createdBy: actor.id,
    lines: [
      { account: ACC.PAYABLE, debit: num(payment.amount), partyType: "SUPPLIER", partyId: payment.supplierId },
      { account: accountCode, credit: num(payment.amount) },
    ],
  });
}

export async function getSupplierPayment(id: string) {
  const payment = await db().supplierPayment.findUnique({ where: { id }, include: { supplier: { select: { id: true, name: true, address: true, phone: true } }, account: { select: { id: true, code: true, name: true } }, po: { select: { id: true, no: true, company: COMPANY_PRINT, giftOrder: { select: { id: true, no: true } } } } } });
  if (!payment) throw notFound("Payment");
  return payment;
}

export function listSupplierPayments(business?: Business) {
  return db().supplierPayment.findMany({ where: { business }, orderBy: { createdAt: "desc" }, include: { supplier: { select: { id: true, name: true } }, account: { select: { id: true, code: true, name: true } }, po: { select: { id: true, no: true, giftOrder: ORDER_PO } } } });
}
