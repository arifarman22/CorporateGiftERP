import { z } from "zod";
import type { Business } from "@/generated/prisma/client";
import { getGiftsSettings } from "@/features/admin/settings";
import { assertReleased } from "@/lib/order-release";
import { approvalOf, cancelApproval, decideApproval, openApproval, resolveStages } from "@/features/approvals/server";
import { notify } from "@/features/notifications/server";
import { ACC, cashAccountFor, post } from "@/lib/accounting";
import { badRequest, notFound } from "@/lib/api/errors";
import { purchaseStagesFor } from "@/lib/approval-levels";
import type { Actor } from "@/lib/auth/actor";
import { DOC, nextDocNo } from "@/lib/doc-no";
import { formatMoney, num, round2, round4 } from "@/lib/money";
import { db, transaction, type Tx } from "@/lib/prisma/client";
import { reserve, stockIn } from "@/lib/stock";
import { amount, dateField, optionalDate, optionalText, optionalUuid, positiveQty, requiredText, uuid } from "@/lib/validation";

export const PAYMENT_METHODS = ["CASH", "BANK", "MOBILE_BANKING", "CHEQUE"] as const;

export const poSchema = z.object({
  supplierId: uuid,
  date: dateField,
  expectedDate: optionalDate,
  giftOrderId: optionalUuid,
  notes: optionalText,
  items: z
    .array(z.object({ productId: uuid, description: requiredText("Description"), qty: positiveQty, unitCost: amount, giftOrderItemId: optionalUuid }))
    .min(1, "Add at least one item"),
});
export type PoInput = z.infer<typeof poSchema>;

function poTotal(items: { qty: unknown; unitCost: unknown }[]) {
  return round2(items.reduce((t, i) => t + num(i.qty) * num(i.unitCost), 0));
}

export async function listPurchaseOrders(business?: Business) {
  const rows = await db().purchaseOrder.findMany({
    where: { business },
    orderBy: { createdAt: "desc" },
    include: {
      supplier: { select: { id: true, name: true } },
      giftOrder: { select: { id: true, no: true, customerPoNo: true } },
      items: { select: { qty: true, unitCost: true, receiptItems: { select: { qty: true, unitCost: true } } } },
      payments: { select: { amount: true } },
    },
  });
  return rows.map(({ items, payments, ...po }) => {
    const ordered = items.reduce((t, i) => t + num(i.qty), 0);
    const received = items.reduce((t, i) => t + i.receiptItems.reduce((s, r) => s + num(r.qty), 0), 0);
    const paid = round2(payments.reduce((t, p) => t + num(p.amount), 0));
    return { ...po, total: poTotal(items), paid, due: round2(poTotal(items.flatMap((i) => i.receiptItems)) - paid), receivedPct: ordered ? Math.round((received / ordered) * 100) : 0 };
  });
}

export async function getPurchaseOrder(id: string) {
  const po = await db().purchaseOrder.findUnique({
    where: { id },
    include: {
      supplier: true,
      giftOrder: { select: { id: true, no: true, customer: { select: { name: true } } } },
      items: {
        orderBy: { lineNo: "asc" },
        include: { receiptItems: { select: { qty: true, rejectedQty: true, damagedQty: true } }, giftOrderItem: { select: { id: true, description: true } } },
      },
      receipts: { orderBy: { date: "asc" }, include: { warehouse: { select: { name: true } }, items: { select: { qty: true, rejectedQty: true, damagedQty: true, unitCost: true } } } },
      payments: { orderBy: { date: "asc" } },
    },
  });
  if (!po) throw notFound("Purchase order");
  const [approvals, approval] = await Promise.all([db().approvalEvent.findMany({ where: { entityType: "PURCHASE_ORDER", entityId: id }, orderBy: { at: "asc" } }), approvalOf({ entityType: "PURCHASE_ORDER", entityId: id })]);
  const items = po.items.map(({ receiptItems, ...item }) => {
    const receivedQty = receiptItems.reduce((t, r) => t + num(r.qty), 0);
    return {
      ...item,
      receivedQty,
      rejectedQty: receiptItems.reduce((t, r) => t + num(r.rejectedQty), 0),
      damagedQty: receiptItems.reduce((t, r) => t + num(r.damagedQty), 0),
      outstandingQty: round4(Math.max(0, num(item.qty) - receivedQty)),
    };
  });
  const receivedValue = round2(po.receipts.reduce((t, r) => t + r.items.reduce((s, i) => s + num(i.qty) * num(i.unitCost), 0), 0));
  const paid = round2(po.payments.reduce((t, p) => t + num(p.amount), 0));
  return { ...po, items, approvals, approval, total: poTotal(po.items), receivedValue, paid };
}

/**
 * Creates a PO in the caller's transaction (also used by Corporate Gifts orders). It waits
 * for the approval stages in Settings that apply to its amount before goods can be received.
 */
export async function createPurchaseOrderTx(tx: Tx, input: PoInput, actor: Actor) {
  if (input.giftOrderId) {
    const order = await tx.giftOrder.findUnique({ where: { id: input.giftOrderId }, select: { releasedAt: true } });
    if (!order) throw notFound("Order");
    assertReleased(order);
  }
  const total = poTotal(input.items);
  const levels = await resolveStages(purchaseStagesFor((await getGiftsSettings(tx)).poApproval, total), tx);
  const po = await tx.purchaseOrder.create({
    data: {
      no: await nextDocNo(tx, DOC.PURCHASE_ORDER, input.date),
      business: "CORPORATE_GIFTS",
      date: input.date,
      supplierId: input.supplierId,
      giftOrderId: input.giftOrderId,
      expectedDate: input.expectedDate,
      notes: input.notes,
      status: levels.length ? "PENDING_APPROVAL" : "ORDERED",
      createdBy: actor.id,
      items: { create: input.items.map((item, i) => ({ ...item, lineNo: i + 1 })) },
    },
    include: { supplier: { select: { name: true } } },
  });
  if (levels.length) {
    await openApproval(tx, actor, { entityType: "PURCHASE_ORDER", entityId: po.id, docNo: po.no, party: po.supplier.name, action: "Purchase value", reason: `Total ${formatMoney(total)}`, levels });
  }
  return po;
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
      }),
    )
    .min(1),
});

/**
 * Goods receipt (partial allowed). Accepted goods go into stock at the PO cost (or a corrected
 * landed cost) and are owed to the supplier: Dr Inventory, Cr Accounts payable. Rejected and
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
    for (const line of lines) {
      const item = byId.get(line.poItemId);
      if (!item) throw badRequest("A line does not belong to this purchase order.");
      const open = num(item.qty) - item.receiptItems.reduce((t, r) => t + num(r.qty), 0);
      if (line.qty > open + 1e-9) throw badRequest(`"${item.description}": only ${round4(open)} left to receive.`);
      const unitCost = line.unitCost ?? num(item.unitCost);
      await tx.goodsReceiptItem.create({ data: { receiptId: receipt.id, poItemId: item.id, qty: line.qty, rejectedQty: line.rejectedQty, damagedQty: line.damagedQty, unitCost } });
      if (line.qty > 0) {
        await stockIn(tx, { date: input.date, productId: item.productId, warehouseId: input.warehouseId, qty: line.qty, unitCost, business: po.business, sourceType: "GOODS_RECEIPT", sourceId: receipt.id, sourceNo: no });
        if (item.giftOrderItemId) await reserve(tx, { orderItemId: item.giftOrderItemId, productId: item.productId, warehouseId: input.warehouseId, qty: line.qty, label: item.description });
      }
      value += line.qty * unitCost;
      item.receiptItems.push({ qty: line.qty as never });
    }
    await post(tx, {
      date: input.date,
      business: po.business,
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
    const body = `${fully ? "All goods received" : "Part of the goods received"}${refused ? `, ${refused} rejected or damaged` : ""} (${no})`;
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
      po: { select: { id: true, no: true, supplier: { select: { name: true } } } },
      warehouse: { select: { name: true } },
      items: { select: { qty: true, rejectedQty: true, damagedQty: true, unitCost: true } },
    },
  });
}

// ─── Supplier payments ───────────────────────────────────────────────────────

export const supplierPaymentSchema = z.object({
  supplierId: uuid,
  date: dateField,
  amount: z.coerce.number().positive("Enter the amount"),
  method: z.enum(PAYMENT_METHODS),
  reference: optionalText,
  poId: optionalUuid,
  notes: optionalText,
});

/** Pays a supplier: Dr Accounts payable, Cr Cash / Bank. */
export function createSupplierPayment(input: z.infer<typeof supplierPaymentSchema>, actor: Actor) {
  return transaction(async (tx) => {
    const no = await nextDocNo(tx, DOC.SUPPLIER_PAYMENT, input.date);
    const payment = await tx.supplierPayment.create({ data: { ...input, no, business: "CORPORATE_GIFTS", createdBy: actor.id } });
    await post(tx, {
      date: input.date,
      business: "CORPORATE_GIFTS",
      memo: `Payment ${no} to supplier${input.reference ? ` (${input.reference})` : ""}`,
      sourceType: "SUPPLIER_PAYMENT",
      sourceId: payment.id,
      sourceNo: no,
      createdBy: actor.id,
      lines: [
        { account: ACC.PAYABLE, debit: input.amount, partyType: "SUPPLIER", partyId: input.supplierId },
        { account: cashAccountFor(input.method), credit: input.amount },
      ],
    });
    return payment;
  });
}

export function listSupplierPayments(business?: Business) {
  return db().supplierPayment.findMany({ where: { business }, orderBy: { createdAt: "desc" }, include: { supplier: { select: { id: true, name: true } }, po: { select: { id: true, no: true } } } });
}
