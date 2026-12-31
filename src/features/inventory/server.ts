import { z } from "zod";
import { companyIdFor } from "@/features/masters/companies";
import { ACC, post } from "@/lib/accounting";
import { badRequest, notFound } from "@/lib/api/errors";
import { recordApproval } from "@/lib/approvals";
import type { Actor } from "@/lib/auth/actor";
import { nextDocNo } from "@/lib/doc-no";
import { num, round2, round4 } from "@/lib/money";
import { db, transaction } from "@/lib/prisma/client";
import { lockStock, reservedQty, stockBalance, stockIn, stockOut } from "@/lib/stock";
import { amount, dateField, requiredText, uuid } from "@/lib/validation";

/** On hand, reserved, available and value per product and warehouse. */
export async function stockSummary() {
  const [moves, reservations, products, warehouses] = await Promise.all([
    db().$queryRaw<{ productId: string; warehouseId: string; qty: unknown; value: unknown }[]>`
      SELECT "productId", "warehouseId", SUM(qty) AS qty, SUM(qty * "unitCost") AS value
      FROM "StockMove" GROUP BY "productId", "warehouseId"`,
    db().stockReservation.groupBy({ by: ["productId", "warehouseId"], _sum: { qty: true } }),
    db().product.findMany({ select: { id: true, sku: true, name: true, unit: true, category: true } }),
    db().warehouse.findMany({ select: { id: true, name: true } }),
  ]);
  const p = new Map(products.map((x) => [x.id, x]));
  const w = new Map(warehouses.map((x) => [x.id, x]));
  const held = new Map(reservations.map((r) => [`${r.productId}:${r.warehouseId}`, num(r._sum.qty)]));
  return moves
    .map((m) => {
      const qty = round4(num(m.qty));
      const reserved = held.get(`${m.productId}:${m.warehouseId}`) ?? 0;
      const value = round2(num(m.value));
      return {
        id: `${m.productId}:${m.warehouseId}`,
        product: p.get(m.productId)!,
        warehouse: w.get(m.warehouseId)!,
        qty,
        reserved,
        available: round4(qty - reserved),
        value,
        avgCost: qty > 0 ? round4(value / qty) : 0,
      };
    })
    .filter((r) => r.qty !== 0 || r.reserved !== 0);
}

export function stockMoves(filter: { productId?: string; warehouseId?: string; from?: Date; to?: Date }) {
  return db().stockMove.findMany({
    where: { productId: filter.productId, warehouseId: filter.warehouseId, date: { gte: filter.from, lte: filter.to } },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 2000,
    include: { product: { select: { sku: true, name: true } }, warehouse: { select: { name: true } } },
  });
}

export const adjustmentSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("ADJUST"), date: dateField, productId: uuid, warehouseId: uuid, qty: z.coerce.number().refine((v) => v !== 0, "Enter + or − quantity"), unitCost: amount.optional(), reason: requiredText("Reason") }),
  z.object({ kind: z.literal("TRANSFER"), date: dateField, productId: uuid, warehouseId: uuid, toWarehouseId: uuid, qty: z.coerce.number().positive(), reason: requiredText("Reason") }),
]);

/**
 * Stock adjustment (approval right on inventory) or transfer between warehouses. Adjustments
 * post to the ledger: gains Dr Inventory / Cr Direct costs, losses the other way.
 */
export function createAdjustment(input: z.infer<typeof adjustmentSchema>, actor: Actor) {
  return transaction(async (tx) => {
    const product = await tx.product.findUnique({ where: { id: input.productId }, select: { name: true } });
    if (!product) throw notFound("Product");
    const no = await nextDocNo(tx, input.kind === "TRANSFER" ? "STK-TR" : "STK-ADJ", input.date);
    const base = { date: input.date, productId: input.productId, business: "CORPORATE_GIFTS" as const, sourceId: no, sourceNo: no };
    if (input.kind === "TRANSFER") {
      if (input.toWarehouseId === input.warehouseId) throw badRequest("Choose a different destination warehouse.");
      const unitCost = await stockOut(tx, { ...base, warehouseId: input.warehouseId, qty: input.qty, sourceType: "STOCK_TRANSFER", label: product.name });
      await stockIn(tx, { ...base, warehouseId: input.toWarehouseId, qty: input.qty, unitCost, sourceType: "STOCK_TRANSFER" });
      await tx.stockAdjustment.create({ data: { no, date: input.date, kind: "TRANSFER", productId: input.productId, warehouseId: input.warehouseId, toWarehouseId: input.toWarehouseId, qty: input.qty, unitCost, reason: input.reason, createdBy: actor.id } });
      return { no };
    }
    let unitCost: number;
    if (input.qty < 0) {
      unitCost = await stockOut(tx, { ...base, warehouseId: input.warehouseId, qty: -input.qty, sourceType: "STOCK_ADJUSTMENT", label: product.name });
    } else {
      await lockStock(tx, input.productId, input.warehouseId);
      unitCost = input.unitCost ?? (await stockBalance(tx, input.productId, input.warehouseId)).avgCost;
      await stockIn(tx, { ...base, warehouseId: input.warehouseId, qty: input.qty, unitCost, sourceType: "STOCK_ADJUSTMENT" });
    }
    const value = round2(Math.abs(input.qty) * unitCost);
    await tx.stockAdjustment.create({ data: { no, date: input.date, kind: "ADJUST", productId: input.productId, warehouseId: input.warehouseId, qty: input.qty, unitCost, reason: input.reason, createdBy: actor.id } });
    await post(tx, {
      date: input.date,
      business: "CORPORATE_GIFTS",
      companyId: await companyIdFor(null, tx),
      memo: `Stock adjustment ${no}: ${input.reason}`,
      sourceType: "STOCK_ADJUSTMENT",
      sourceId: no,
      sourceNo: no,
      createdBy: actor.id,
      lines: input.qty > 0 ? [{ account: ACC.INVENTORY, debit: value }, { account: ACC.DIRECT_COSTS, credit: value }] : [{ account: ACC.DIRECT_COSTS, debit: value }, { account: ACC.INVENTORY, credit: value }],
    });
    await recordApproval(tx, actor, { entityType: "STOCK_ADJUSTMENT", entityId: no, action: "Stock adjustment", decision: "APPROVED", reason: input.reason });
    return { no };
  });
}

export async function listAdjustments() {
  const rows = await db().stockAdjustment.findMany({ orderBy: { createdAt: "desc" }, take: 500 });
  const [products, warehouses] = await Promise.all([db().product.findMany({ select: { id: true, name: true } }), db().warehouse.findMany({ select: { id: true, name: true } })]);
  const p = new Map(products.map((x) => [x.id, x.name]));
  const w = new Map(warehouses.map((x) => [x.id, x.name]));
  return rows.map((r) => ({ ...r, productName: p.get(r.productId), warehouseName: w.get(r.warehouseId), toWarehouseName: r.toWarehouseId ? w.get(r.toWarehouseId) : null }));
}

/** Free stock of one product in one warehouse (for forms). */
export async function availability(productId: string, warehouseId: string) {
  return transaction(async (tx) => {
    const balance = await stockBalance(tx, productId, warehouseId);
    const reserved = await reservedQty(tx, productId, warehouseId);
    return { ...balance, reserved, available: round4(balance.qty - reserved) };
  });
}

