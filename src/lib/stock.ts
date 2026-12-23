import type { Business } from "@/generated/prisma/client";
import { badRequest } from "@/lib/api/errors";
import { num, round4 } from "@/lib/money";
import type { Tx } from "@/lib/prisma/client";

/**
 * Locks one product in one warehouse until the transaction ends, so two deliveries or
 * reservations cannot both take the last units (blueprint §05: transactional reservations).
 */
export async function lockStock(tx: Tx, productId: string, warehouseId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${productId}:${warehouseId}`}))`;
}

/** On-hand quantity and value of a product in a warehouse. */
export async function stockBalance(tx: Tx, productId: string, warehouseId: string) {
  const [row] = await tx.$queryRaw<{ qty: unknown; value: unknown }[]>`
    SELECT COALESCE(SUM(qty), 0) AS qty, COALESCE(SUM(qty * "unitCost"), 0) AS value
    FROM "StockMove" WHERE "productId" = ${productId} AND "warehouseId" = ${warehouseId}`;
  const qty = round4(num(row?.qty));
  const value = num(row?.value);
  return { qty, value, avgCost: qty > 0 ? round4(value / qty) : 0 };
}

/** Quantity reserved in a warehouse, optionally leaving out one order line's own reservation. */
export async function reservedQty(tx: Tx, productId: string, warehouseId: string, exceptOrderItemId?: string) {
  const agg = await tx.stockReservation.aggregate({
    where: { productId, warehouseId, ...(exceptOrderItemId ? { orderItemId: { not: exceptOrderItemId } } : {}) },
    _sum: { qty: true },
  });
  return num(agg._sum.qty);
}

interface MoveInput {
  date: Date;
  productId: string;
  warehouseId: string;
  business: Business;
  sourceType: string;
  sourceId: string;
  sourceNo: string;
}

export async function stockIn(tx: Tx, input: MoveInput & { qty: number; unitCost: number }) {
  if (input.qty <= 0) return;
  await tx.stockMove.create({ data: { ...input, qty: input.qty, unitCost: input.unitCost } });
}

/**
 * Takes goods out of stock. `unitCost` defaults to the warehouse's weighted-average cost; a
 * caller that knows the specific cost (goods bought for this order line) passes it.
 * Never below zero, and never into stock reserved for other order lines.
 */
export async function stockOut(tx: Tx, input: MoveInput & { qty: number; unitCost?: number; label: string; forOrderItemId?: string }) {
  if (input.qty <= 0) return 0;
  await lockStock(tx, input.productId, input.warehouseId);
  const balance = await stockBalance(tx, input.productId, input.warehouseId);
  const heldForOthers = await reservedQty(tx, input.productId, input.warehouseId, input.forOrderItemId);
  const available = round4(balance.qty - heldForOthers);
  if (available + 1e-9 < input.qty) {
    throw badRequest(
      `Not enough stock of "${input.label}": ${balance.qty} on hand${heldForOthers ? `, ${round4(heldForOthers)} reserved for other orders` : ""}, ${input.qty} needed.`,
    );
  }
  const unitCost = round4(input.unitCost ?? balance.avgCost);
  const { label: _label, forOrderItemId: _for, ...move } = input;
  await tx.stockMove.create({ data: { ...move, qty: -input.qty, unitCost } });
  return unitCost;
}

/** Adds (or with a negative qty, releases) stock reserved for an order line. */
export async function reserve(tx: Tx, input: { orderItemId: string; productId: string; warehouseId: string; qty: number; label: string }) {
  if (input.qty === 0) return;
  await lockStock(tx, input.productId, input.warehouseId);
  const current = await tx.stockReservation.findUnique({ where: { orderItemId_warehouseId: { orderItemId: input.orderItemId, warehouseId: input.warehouseId } } });
  const next = round4(num(current?.qty) + input.qty);
  if (input.qty > 0) {
    const balance = await stockBalance(tx, input.productId, input.warehouseId);
    const others = await reservedQty(tx, input.productId, input.warehouseId, input.orderItemId);
    if (next > balance.qty - others + 1e-9) {
      throw badRequest(`Only ${round4(Math.max(0, balance.qty - others))} of "${input.label}" is free to reserve in this warehouse.`);
    }
  }
  if (next <= 0) {
    if (current) await tx.stockReservation.delete({ where: { id: current.id } });
    return;
  }
  await tx.stockReservation.upsert({
    where: { orderItemId_warehouseId: { orderItemId: input.orderItemId, warehouseId: input.warehouseId } },
    create: { orderItemId: input.orderItemId, productId: input.productId, warehouseId: input.warehouseId, qty: next },
    update: { qty: next },
  });
}

/** Releases every reservation of an order (order closed or cancelled). */
export async function releaseOrderReservations(tx: Tx, orderId: string) {
  await tx.stockReservation.deleteMany({ where: { orderItem: { orderId } } });
}
