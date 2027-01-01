import { z } from "zod";
import { getGiftsSettings } from "@/features/admin/settings";
import { assertMaySign, cancelApproval } from "@/features/approvals/server";
import { overheadShares } from "@/features/finance/order-results";
import { applyOrderAdvances, createReceipt, LIVE_REFUNDS, PAYMENT_METHODS, unusedOf } from "@/features/finance/server";
import { COMPANY_NAME, COMPANY_PRINT, companyIdFor } from "@/features/masters/companies";
import { notify } from "@/features/notifications/server";
import { createPurchaseOrderTx, poTermsSchema } from "@/features/purchase/server";
import { ACC, moneyAccount, post, reverse } from "@/lib/accounting";
import { AppError, badRequest, notFound } from "@/lib/api/errors";
import { recordApproval } from "@/lib/approvals";
import { quotationStagesFor } from "@/lib/approval-levels";
import type { Actor } from "@/lib/auth/actor";
import { costType, costTypeLabel, isStocked } from "@/lib/cost-types";
import { DOC, nextDocNo, nextMasterCode } from "@/lib/doc-no";
import { type ImportCosts, importCostLines, supplierPrice } from "@/lib/import-costs";
import { discountLeft, invoiceDiscount, lowMarginCount, marginOf, num, round2, round4 } from "@/lib/money";
import { poTotals } from "@/lib/po-total";
import { assertReleased } from "@/lib/order-release";
import { PO_NOS } from "@/lib/po-numbers";
import { can } from "@/lib/permissions";
import { db, transaction, type Tx } from "@/lib/prisma/client";
import { lockStock, releaseOrderReservations, reserve, stockBalance, reservedQty, stockIn, stockOut } from "@/lib/stock";
import { amount, dateField, optionalDate, optionalText, optionalUuid, positiveQty, requiredText, todayIso, uuid } from "@/lib/validation";

const ORDER_INCLUDE = {
  customer: { select: { id: true, code: true, name: true, billingAddress: true, deliveryAddress: true, phone: true, creditDays: true } },
  company: COMPANY_NAME,
  inquiry: { select: { id: true, no: true } },
  quotation: { select: { id: true, no: true, revision: true } },
  items: {
    orderBy: { lineNo: "asc" as const },
    include: {
      poItems: { select: { qty: true, unitCost: true, po: { select: { status: true, supplierId: true } }, receiptItems: { select: { qty: true, unitCost: true } } } },
      deliveryItems: { select: { qty: true, freeQty: true, unitCost: true } },
      invoiceItems: { select: { qty: true, amount: true, invoice: { select: { status: true, subtotal: true, discount: true } } } },
      creditNoteItems: { select: { qty: true, amount: true, returnedQty: true, unitCost: true } },
      reservations: { select: { qty: true, warehouseId: true, warehouse: { select: { name: true } } } },
    },
  },
  purchaseOrders: { orderBy: { createdAt: "asc" as const }, include: { supplier: { select: { id: true, name: true } }, items: { select: { qty: true, unitCost: true } }, receipts: { select: { items: { select: { qty: true, unitCost: true } } } }, payments: { select: { amount: true } } } },
  expenses: { orderBy: { date: "asc" as const }, include: { supplier: { select: { name: true } }, account: { select: { name: true } }, orderItem: { select: { description: true } }, product: { select: { name: true, unit: true } }, warehouse: { select: { name: true } } } },
  deliveries: { orderBy: { date: "asc" as const }, include: { warehouse: { select: { name: true } }, items: { select: { qty: true, freeQty: true } } } },
  invoices: { orderBy: { date: "asc" as const }, include: { allocations: { select: { amount: true } }, creditNotes: { select: { total: true } } } },
  creditNotes: { orderBy: { date: "asc" as const }, include: { invoice: { select: { no: true } } } },
  advances: { orderBy: { date: "asc" as const }, select: { id: true, no: true, date: true, amount: true, method: true, reference: true, account: { select: { name: true } }, allocations: { select: { amount: true } }, refunds: LIVE_REFUNDS } },
};

type LoadedOrder = NonNullable<Awaited<ReturnType<typeof loadOrder>>>;
type LoadedItem = LoadedOrder["items"][number];

function loadOrder(id: string, client: Tx = db()) {
  return client.giftOrder.findUnique({ where: { id }, include: ORDER_INCLUDE });
}

/** Delivered pieces that count for the order: without the free extra ones. */
const paidQty = (rows: { qty: unknown; freeQty: unknown }[]) => rows.reduce((t, d) => t + num(d.qty) - num(d.freeQty), 0);

/** Blueprint §05 quantity integrity: every quantity of a line, kept apart. */
export function progressOf(item: LoadedItem) {
  const live = item.poItems.filter((p) => p.po.status !== "CANCELLED");
  const sumQty = (rows: { qty: unknown }[]) => rows.reduce((t, r) => t + num(r.qty), 0);
  return {
    orderedQty: num(item.qty),
    purchasedQty: round4(sumQty(live)),
    receivedQty: round4(item.poItems.reduce((t, p) => t + sumQty(p.receiptItems), 0)),
    reservedQty: round4(sumQty(item.reservations)),
    /** Of what was ordered. Extra pieces given free are apart. */
    deliveredQty: round4(paidQty(item.deliveryItems)),
    freeQty: round4(item.deliveryItems.reduce((t, d) => t + num(d.freeQty), 0)),
    invoicedQty: round4(sumQty(item.invoiceItems.filter((i) => i.invoice.status !== "CANCELLED"))),
    returnedQty: round4(item.creditNoteItems.reduce((t, c) => t + num(c.returnedQty), 0)),
  };
}

export function orderTotals(order: { discount: unknown; vatPct: unknown; items: { qty: unknown; unitPrice: unknown }[] }) {
  const subtotal = round2(order.items.reduce((t, i) => t + num(i.qty) * num(i.unitPrice), 0));
  const net = round2(subtotal - num(order.discount));
  const vat = round2((net * num(order.vatPct)) / 100);
  return { subtotal, discount: num(order.discount), net, vat, total: round2(net + vat) };
}

/**
 * Profitability (blueprint §06):
 * - Estimated gross profit = quoted net revenue − estimated direct costs (quotation cost sheet).
 * - Actual gross profit = recognised net revenue (invoiced − discounts − credit notes)
 *   − actual COGS (goods delivered less returned, plus the direct costs: printing, transport, …).
 * - Order contribution = actual gross profit − attributable non-COGS costs (samples, other).
 * - Net profit = contribution − the order's share of rent, salary and bills (overheadShares).
 * Costs not tied to a line are shared by value or quantity, as chosen on the expense.
 */
export function profitOf(order: LoadedOrder, sampleCost: number, overhead = 0) {
  const totals = orderTotals(order);
  const totalQty = order.items.reduce((t, i) => t + num(i.qty), 0);
  const shareOf = (item: LoadedItem, basis: "VALUE" | "QUANTITY") => {
    if (basis === "QUANTITY") return totalQty > 0 ? num(item.qty) / totalQty : 1 / order.items.length;
    return totals.subtotal > 0 ? (num(item.qty) * num(item.unitPrice)) / totals.subtotal : 1 / order.items.length;
  };
  const lines = order.items.map((item) => {
    const valueShare = shareOf(item, "VALUE");
    const estRevenue = round2(num(item.qty) * num(item.unitPrice) - num(order.discount) * valueShare);
    const estCost = round2(num(item.qty) * num(item.estUnitCost));
    const invoiced = item.invoiceItems
      .filter((i) => i.invoice.status !== "CANCELLED")
      .reduce((t, i) => {
        const invShare = num(i.invoice.subtotal) > 0 ? num(i.amount) / num(i.invoice.subtotal) : 0;
        return t + num(i.amount) - num(i.invoice.discount) * invShare;
      }, 0);
    const credited = item.creditNoteItems.reduce((t, c) => t + num(c.amount), 0);
    const revenue = round2(invoiced - credited);
    const goodsCost = round2(
      item.deliveryItems.reduce((t, d) => t + num(d.qty) * num(d.unitCost), 0) - item.creditNoteItems.reduce((t, c) => t + num(c.returnedQty) * num(c.unitCost), 0),
    );
    let directCost = 0;
    let otherCost = 0;
    for (const e of order.expenses) {
      if (e.cancelledAt) continue;
      const part = e.orderItemId ? (e.orderItemId === item.id ? num(e.amount) : 0) : num(e.amount) * shareOf(item, e.allocationBasis);
      if (e.isDirect) directCost += part;
      else otherCost += part;
    }
    otherCost += sampleCost * valueShare;
    const cogs = round2(goodsCost + directCost);
    const grossProfit = round2(revenue - cogs);
    return {
      orderItemId: item.id,
      description: item.description,
      estRevenue,
      estCost,
      estProfit: round2(estRevenue - estCost),
      estMarginPct: marginOf(estRevenue, estCost),
      revenue,
      goodsCost,
      directCost: round2(directCost),
      cogs,
      grossProfit,
      grossMarginPct: marginOf(revenue, cogs),
      otherCost: round2(otherCost),
      contribution: round2(grossProfit - otherCost),
    };
  });
  const add = (pick: (i: (typeof lines)[number]) => number) => round2(lines.reduce((t, i) => t + pick(i), 0));
  const estRevenue = add((i) => i.estRevenue);
  const estCost = add((i) => i.estCost);
  const revenue = add((i) => i.revenue);
  const cogs = add((i) => i.cogs);
  const grossProfit = round2(revenue - cogs);
  const otherCost = add((i) => i.otherCost);
  // The office cost follows the sales, line by line as between the orders.
  const items = lines.map((line, i) => {
    const share = round2(revenue > 0 ? (overhead * line.revenue) / revenue : overhead * shareOf(order.items[i], "VALUE"));
    const { deliveredQty, returnedQty } = progressOf(order.items[i]);
    const soldQty = round4(deliveredQty - returnedQty);
    return { ...line, overhead: share, netProfit: round2(line.contribution - share), soldQty, fullUnitCost: soldQty > 0 ? round2((line.cogs + line.otherCost + share) / soldQty) : null };
  });
  return {
    items,
    order: {
      estRevenue,
      estCost,
      estProfit: round2(estRevenue - estCost),
      estMarginPct: marginOf(estRevenue, estCost),
      revenue,
      goodsCost: add((i) => i.goodsCost),
      directCost: add((i) => i.directCost),
      cogs,
      grossProfit,
      grossMarginPct: marginOf(revenue, cogs),
      sampleCost,
      otherCost,
      contribution: round2(grossProfit - otherCost),
      overhead,
      netProfit: round2(grossProfit - otherCost - overhead),
      /**
       * Actual gross profit against the estimate (positive = better than quoted). The estimate may
       * hold the sample price, which is no part of the actual gross profit; it is left out here.
       */
      variance: round2(grossProfit - (estRevenue - estCost) - order.items.reduce((t, i) => t + num(i.qty) * num(i.estSampleCost), 0)),
    },
  };
}

/** Things still open on an order, shown before it is closed (blueprint §06). */
export function closeChecks(order: LoadedOrder) {
  const checks: string[] = [];
  for (const item of order.items) {
    const p = progressOf(item);
    const label = `Line ${item.lineNo} ${item.description}`;
    if (p.purchasedQty > p.receivedQty + 1e-9) checks.push(`${label}: ${round4(p.purchasedQty - p.receivedQty)} ordered from suppliers but not received.`);
    if (p.deliveredQty + 1e-9 < p.orderedQty) checks.push(`${label}: ${round4(p.orderedQty - p.deliveredQty)} not delivered.`);
    if (p.invoicedQty + 1e-9 < p.deliveredQty) checks.push(`${label}: ${round4(p.deliveredQty - p.invoicedQty)} delivered but not invoiced.`);
    if (p.reservedQty > 0) checks.push(`${label}: ${p.reservedQty} still reserved in stock (released on closing).`);
  }
  for (const inv of order.invoices) {
    if (inv.status === "CANCELLED") continue;
    const open = round2(num(inv.total) - inv.allocations.reduce((t, a) => t + num(a.amount), 0) - inv.creditNotes.reduce((t, c) => t + num(c.total), 0));
    if (open > 0.009) checks.push(`Invoice ${inv.no}: ${open.toFixed(2)} not yet received from the customer.`);
  }
  return checks;
}

async function sampleCostFor(inquiryId: string | null, client: Tx = db()) {
  if (!inquiryId) return 0;
  const samples = await client.giftSample.findMany({ where: { inquiryId, status: { not: "REQUESTED" } }, select: { cost: true } });
  return round2(samples.reduce((t, s) => t + num(s.cost), 0));
}

/**
 * The quantities of every line in one query, counted as progressOf does. Inside a transaction
 * loadOrder is too slow: it is some 36 queries, each a round trip to a database far away.
 */
async function lineQuantities(tx: Tx, orderId: string) {
  const rows = await tx.$queryRaw<{ id: string; unitPrice: unknown; ordered: unknown; purchased: unknown; delivered: unknown; invoiced: unknown }[]>`
    SELECT i."id", i."unitPrice", i."qty" AS ordered,
      (SELECT COALESCE(SUM(p."qty"), 0) FROM "PurchaseOrderItem" p JOIN "PurchaseOrder" po ON po."id" = p."poId" WHERE p."giftOrderItemId" = i."id" AND po."status" <> 'CANCELLED') AS purchased,
      (SELECT COALESCE(SUM(d."qty" - d."freeQty"), 0) FROM "GiftDeliveryItem" d WHERE d."orderItemId" = i."id") AS delivered,
      (SELECT COALESCE(SUM(v."qty"), 0) FROM "GiftInvoiceItem" v JOIN "GiftInvoice" inv ON inv."id" = v."invoiceId" WHERE v."orderItemId" = i."id" AND inv."status" <> 'CANCELLED') AS invoiced
    FROM "GiftOrderItem" i WHERE i."orderId" = ${orderId} ORDER BY i."lineNo"`;
  return rows.map((r) => ({ id: r.id, unitPrice: num(r.unitPrice), orderedQty: num(r.ordered), purchasedQty: round4(num(r.purchased)), deliveredQty: round4(num(r.delivered)), invoicedQty: round4(num(r.invoiced)) }));
}

/** Fulfilment status from the line quantities. Closed and cancelled are set by people only. */
async function refreshStatus(tx: Tx, orderId: string) {
  const order = await tx.giftOrder.findUnique({ where: { id: orderId }, select: { status: true } });
  if (!order || order.status === "CLOSED" || order.status === "CANCELLED") return;
  const lines = await lineQuantities(tx, orderId);
  const delivered = lines.every((l) => l.deliveredQty + 1e-9 >= l.orderedQty);
  const someDelivered = lines.some((l) => l.deliveredQty > 0);
  const buying = lines.some((l) => l.purchasedQty > 0);
  const status = delivered ? "DELIVERED" : someDelivered ? "PARTIALLY_DELIVERED" : buying ? "IN_PROCUREMENT" : "CONFIRMED";
  if (status !== order.status) await tx.giftOrder.update({ where: { id: orderId }, data: { status } });
}

const isOpen = (status: string) => status !== "CLOSED" && status !== "CANCELLED";

function invoiceState(order: LoadedOrder) {
  const live = order.invoices.filter((i) => i.status !== "CANCELLED");
  const invoiced = round2(live.reduce((t, i) => t + num(i.total), 0));
  const received = round2(live.reduce((t, i) => t + i.allocations.reduce((s, a) => s + num(a.amount), 0), 0));
  const credited = round2(live.reduce((t, i) => t + i.creditNotes.reduce((s, c) => s + num(c.total), 0), 0));
  const outstanding = round2(invoiced - received - credited);
  /** Received for the order and not used on an invoice yet. */
  const advance = round2(order.advances.reduce((t, r) => t + unusedOf(r), 0));
  const settled = round2(received + credited + advance);
  const billed = live.length > 0 && order.items.every((i) => progressOf(i).invoicedQty + 1e-9 >= num(i.qty));
  // Once everything is billed the invoices count: they may hold an extra discount.
  const total = billed ? invoiced : orderTotals(order).total;
  const paymentStatus = billed && outstanding <= 0.009 ? "PAID" : settled > 0.009 ? "PARTIALLY_PAID" : live.length ? "UNPAID" : "NOT_INVOICED";
  const paidPct = paymentStatus === "PAID" ? 100 : total > 0 ? Math.min(100, Math.round((settled / total) * 100)) : 0;
  return { invoicedTotal: invoiced, received, credited, outstanding, advance, toPay: Math.max(0, round2(total - settled)), paymentStatus, paidPct };
}

/**
 * What the customer will really pay, and when. Companies keep back the VAT and an advance income
 * tax (AIT) and give certificates for them, so less than the bill arrives. This is a forecast only;
 * the books keep the full invoice. The date is that of the oldest unpaid invoice, else the bill
 * submission date plus the credit days.
 */
export function expectedPayment(order: LoadedOrder, defaultAitPct: number) {
  const aitPct = order.aitPct === null ? defaultAitPct : num(order.aitPct);
  const { net, vat } = orderTotals(order);
  const ait = round2((net * aitPct) / 100);
  const unpaid = order.invoices.filter((i) => (i.status === "UNPAID" || i.status === "PARTIALLY_PAID") && i.dueDate).map((i) => i.dueDate!.getTime());
  const billed = order.billSubmissionDate && order.billSubmissionDate.getTime() + (order.creditDays ?? order.customer.creditDays) * 86_400_000;
  const paid = order.status === "CANCELLED" || (order.items.every((i) => progressOf(i).invoicedQty + 1e-9 >= num(i.qty)) && invoiceState(order).outstanding <= 0);
  const time = unpaid.length ? Math.min(...unpaid) : billed;
  return { vat, ait, aitPct, amount: round2(net - ait), date: paid || !time ? null : new Date(time) };
}

/** The same customer PO entered twice would bill the customer twice. */
export async function assertNewPo(tx: Tx, customerId: string, poNo: string | null, exceptId?: string) {
  if (!poNo) return;
  const other = await tx.giftOrder.findFirst({ where: { customerId, customerPoNo: { equals: poNo, mode: "insensitive" }, status: { not: "CANCELLED" }, id: { not: exceptId } }, select: { no: true } });
  if (other) throw badRequest(`This customer's PO ${poNo} is already on order ${other.no}. Check the PO number.`);
}

export async function listOrders() {
  const orders = await db().giftOrder.findMany({ orderBy: { createdAt: "desc" }, include: ORDER_INCLUDE });
  const [{ aitPct }, overhead] = await Promise.all([getGiftsSettings(), overheadShares()]);
  return Promise.all(
    orders.map(async (order) => {
      const lines = order.items.map(progressOf);
      const qty = lines.reduce((t, l) => t + l.orderedQty, 0);
      const pct = (pick: (l: (typeof lines)[number]) => number) => (qty > 0 ? Math.round((lines.reduce((t, l) => t + Math.min(pick(l), l.orderedQty), 0) / qty) * 100) : 0);
      const profit = profitOf(order, await sampleCostFor(order.inquiryId), overhead.byOrder.get(order.id));
      return {
        id: order.id,
        no: order.no,
        date: order.date,
        status: order.status,
        customer: order.customer,
        company: order.company,
        /** Entered without inquiry and quotation. */
        direct: !order.quotationId,
        customerPoNo: order.customerPoNo,
        /** Our purchase orders for it, so an order is found by either PO number. */
        supplierPos: order.purchaseOrders.map((p) => p.no),
        released: !!order.releasedAt,
        owner: order.ownerId ? { id: order.ownerId, name: order.ownerName } : null,
        deliveryDate: order.deliveryDate,
        updatedAt: order.updatedAt,
        ...orderTotals(order),
        purchasedPct: pct((l) => l.purchasedQty),
        receivedPct: pct((l) => l.receivedQty),
        deliveredPct: pct((l) => l.deliveredQty),
        invoicedPct: pct((l) => l.invoicedQty),
        ...invoiceState(order),
        expected: expectedPayment(order, aitPct),
        profit: profit.order,
      };
    }),
  );
}

/** What was sold in a period, per product, with its actual profit (best items report). */
export async function soldItems(filter: { from: Date; to: Date; customerId?: string; ownerId?: string }) {
  const orders = await db().giftOrder.findMany({
    where: { date: { gte: filter.from, lte: filter.to }, status: { not: "CANCELLED" }, customerId: filter.customerId, ownerId: filter.ownerId },
    include: ORDER_INCLUDE,
  });
  const rows = new Map<string, { productId: string; orders: number; qty: number; orderValue: number; revenue: number; cost: number; profit: number }>();
  for (const order of orders) {
    const profit = profitOf(order, await sampleCostFor(order.inquiryId));
    const counted = new Set<string>();
    for (const [i, item] of order.items.entries()) {
      const p = profit.items[i];
      const row = rows.get(item.productId) ?? { productId: item.productId, orders: 0, qty: 0, orderValue: 0, revenue: 0, cost: 0, profit: 0 };
      if (!counted.has(item.productId)) row.orders += 1;
      counted.add(item.productId);
      row.qty = round4(row.qty + num(item.qty));
      row.orderValue = round2(row.orderValue + p.estRevenue);
      row.revenue = round2(row.revenue + p.revenue);
      row.cost = round2(row.cost + p.cogs + p.otherCost);
      row.profit = round2(row.profit + p.contribution);
      rows.set(item.productId, row);
    }
  }
  const products = await db().product.findMany({ where: { id: { in: [...rows.keys()] } }, select: { id: true, name: true, sku: true, unit: true } });
  const byId = new Map(products.map((p) => [p.id, p]));
  return [...rows.values()].map((r) => ({ ...r, product: byId.get(r.productId)! }));
}

/**
 * The costs on top of the supplier's price the order was priced with, and what was recorded of each so far. The
 * purchase order holds only the supplier's price, so these are paid and recorded as order costs.
 */
function importPlanOf(order: LoadedOrder, plan: Map<string, { unitPrice: unknown; exchangeRate: unknown; importCosts: unknown; allocatedQty: unknown }[]>) {
  const rows = new Map<string, { label: string; type: string; planned: number }>();
  for (const item of order.items) {
    const offers = plan.get(item.productId) ?? [];
    const chosen = offers.reduce((t, o) => t + num(o.allocatedQty), 0);
    for (const o of offers) {
      // The customer may have ordered another quantity than was asked for.
      const qty = chosen > 0 ? (num(item.qty) * num(o.allocatedQty)) / chosen : num(item.qty);
      for (const line of importCostLines(o.importCosts as ImportCosts | null, supplierPrice(o))) {
        const row = rows.get(line.id) ?? { label: line.label, type: line.expense, planned: 0 };
        rows.set(line.id, { ...row, planned: row.planned + qty * line.perUnit });
      }
    }
  }
  const recorded = (type: string) => round2(order.expenses.filter((e) => !e.cancelledAt && e.type === type).reduce((t, e) => t + num(e.amount), 0));
  return [...rows].map(([id, r]) => ({ id, ...r, planned: round2(r.planned), recorded: recorded(r.type) }));
}

export async function getOrder(id: string) {
  const order = await loadOrder(id);
  if (!order) throw notFound("Order");
  const [sampleCost, overhead, approvals, proofs] = await Promise.all([
    sampleCostFor(order.inquiryId),
    overheadShares(),
    db().approvalEvent.findMany({ where: { entityType: "GIFT_ORDER", entityId: id }, orderBy: { at: "asc" } }),
    db().attachment.groupBy({ by: ["entityId"], where: { entityType: "GIFT_DELIVERY", entityId: { in: order.deliveries.map((d) => d.id) } }, _count: true }),
  ]);
  const proofsOf = new Map(proofs.map((p) => [p.entityId, p._count]));
  // Purchase planning: the supplier and price picked during sourcing, per product.
  const sourced = order.inquiryId
    ? await db().giftInquiryItem.findMany({
        where: { inquiryId: order.inquiryId },
        select: { productId: true, offers: { where: { isSelected: true }, select: { supplierId: true, unitPrice: true, exchangeRate: true, importCosts: true, allocatedQty: true, supplier: { select: { name: true } } } } },
      })
    : [];
  const plan = new Map(sourced.filter((s) => s.productId).map((s) => [s.productId!, s.offers]));
  return {
    ...order,
    creditDays: order.creditDays ?? order.customer.creditDays,
    items: order.items.map((item) => {
      const { poItems: _p, deliveryItems, invoiceItems: _i, creditNoteItems: _c, ...rest } = item;
      return {
        ...rest,
        ...progressOf(item),
        /** What the free extra pieces cost us. */
        freeCost: round2(deliveryItems.reduce((t, d) => t + num(d.freeQty) * num(d.unitCost), 0)),
        sourcing: (plan.get(item.productId) ?? []).map((o) => ({
          supplierId: o.supplierId,
          supplierName: o.supplier.name,
          unitCost: supplierPrice(o),
          qty: o.allocatedQty === null ? num(item.qty) : num(o.allocatedQty),
        })),
      };
    }),
    importPlan: importPlanOf(order, plan),
    purchaseOrders: order.purchaseOrders.map(({ items, receipts, payments, ...po }) => {
      const value = (rows: { qty: unknown; unitCost: unknown }[]) => round2(rows.reduce((t, i) => t + num(i.qty) * num(i.unitCost), 0));
      const received = value(receipts.flatMap((r) => r.items));
      const paid = round2(payments.reduce((t, p) => t + num(p.amount), 0));
      // Below zero: paid ahead of the goods.
      return { ...po, total: poTotals({ ...po, items }).grand, received, paid, due: round2(received - paid) };
    }),
    deliveries: order.deliveries.map(({ items, ...d }) => ({ ...d, qty: items.reduce((t, i) => t + num(i.qty), 0), freeQty: items.reduce((t, i) => t + num(i.freeQty), 0), proofs: proofsOf.get(d.id) ?? 0 })),
    advances: order.advances.map(({ allocations, refunds, ...r }) => {
      const applied = round2(allocations.reduce((t, a) => t + num(a.amount), 0));
      return { ...r, applied, unapplied: unusedOf({ ...r, allocations, refunds }) };
    }),
    invoices: order.invoices.map(({ allocations, creditNotes, ...inv }) => {
      const paid = round2(allocations.reduce((t, a) => t + num(a.amount), 0));
      const credited = round2(creditNotes.reduce((t, c) => t + num(c.total), 0));
      return { ...inv, paid, credited, outstanding: inv.status === "CANCELLED" ? 0 : round2(num(inv.total) - paid - credited) };
    }),
    totals: orderTotals(order),
    billing: invoiceState(order),
    expected: expectedPayment(order, (await getGiftsSettings()).aitPct),
    profit: profitOf(order, sampleCost, overhead.byOrder.get(order.id)),
    closeChecks: isOpen(order.status) ? closeChecks(order) : [],
    approvals,
  };
}

export const orderUpdateSchema = z.object({
  customerPoNo: optionalText,
  customerPoDate: optionalDate,
  deliveryDate: optionalDate,
  billSubmissionDate: optionalDate,
  creditDays: z.coerce.number().int().min(0).max(365).nullish(),
  deliveryAddress: optionalText,
  paymentTerms: optionalText,
  notes: optionalText,
  /** Left out: not changed. */
  ownerId: uuid.optional(),
  companyId: uuid.optional(),
  vatPct: z.coerce.number().min(0).max(100).optional(),
  aitPct: z.coerce.number().min(0).max(99).optional(),
});

async function ownerOf(ownerId: string, client: Tx = db()) {
  const user = await client.user.findUnique({ where: { id: ownerId }, select: { id: true, name: true } });
  if (!user) throw badRequest("Choose the assigned employee.");
  return { ownerId: user.id, ownerName: user.name };
}

export async function updateOrder(id: string, input: z.infer<typeof orderUpdateSchema>) {
  const order = await db().giftOrder.findUnique({ where: { id }, select: { status: true, customerId: true, customerPoNo: true, vatPct: true, ownerId: true, companyId: true, company: { select: { name: true } }, _count: { select: { invoices: { where: { status: { not: "CANCELLED" } } }, purchaseOrders: { where: { status: { not: "CANCELLED" } } }, deliveries: true, advances: true, expenses: { where: { cancelledAt: null } } } } } });
  if (!order) throw notFound("Order");
  if (!isOpen(order.status)) throw badRequest("This order is closed.");
  if (input.customerPoNo !== order.customerPoNo) await assertNewPo(db(), order.customerId, input.customerPoNo, id);
  // Invoices of one order must not carry different VAT rates.
  if (input.vatPct !== undefined && input.vatPct !== num(order.vatPct) && order._count.invoices > 0) throw badRequest("This order is already invoiced, so its VAT can no longer be changed. Cancel the invoice first.");
  if (input.companyId && input.companyId !== order.companyId) {
    await companyIdFor(input.companyId);
    // These documents are already in the name of the first company.
    const made = [order._count.purchaseOrders && "purchase orders", order._count.deliveries && "challans", order._count.invoices && "invoices", order._count.advances && "advances", order._count.expenses && "costs"].filter(Boolean);
    if (made.length) throw badRequest(`This order already has ${made.join(", ")} in the name of ${order.company.name}, so its company can no longer be changed.`);
  }
  const owner = input.ownerId && input.ownerId !== order.ownerId ? await ownerOf(input.ownerId) : {};
  return db().giftOrder.update({ where: { id }, data: { ...input, ...owner } });
}

// ─── Direct orders and release ───────────────────────────────────────────────

/** Gift lines typed as free text become catalogue products when the order is confirmed. */
export async function productFor(tx: Tx, item: { productId: string | null; description: string; unitCost: unknown; unitPrice: unknown }) {
  if (item.productId) return item.productId;
  const product = await tx.product.create({
    data: { sku: await nextMasterCode(tx, DOC.PRODUCT), name: item.description.slice(0, 190), category: "Corporate Gifts", standardCost: round2(num(item.unitCost)), sellingPrice: round2(num(item.unitPrice)) },
  });
  return product.id;
}

export const directOrderSchema = z.object({
  customerId: uuid,
  /** "Ordered By": one of our companies. Left out: the main one. */
  companyId: optionalUuid,
  date: dateField,
  /** Left out: the person entering it. */
  ownerId: optionalUuid,
  customerPoNo: optionalText,
  customerPoDate: optionalDate,
  deliveryDate: optionalDate,
  billSubmissionDate: optionalDate,
  creditDays: z.coerce.number().int().min(0).max(365).nullish(),
  deliveryAddress: optionalText,
  paymentTerms: optionalText,
  notes: optionalText,
  discount: amount.default(0),
  vatPct: z.coerce.number().min(0).max(100).default(0),
  aitPct: z.coerce.number().min(0).max(99).optional(),
  items: z
    .array(z.object({ productId: optionalUuid, description: requiredText("Item description"), qty: positiveQty, unitPrice: amount, unitCost: z.coerce.number({ error: "Enter the estimated cost" }).positive("Enter the estimated cost") }))
    .min(1, "Add at least one item"),
});

/** A sales order for a customer who orders straight away, without inquiry and quotation. */
export function createDirectOrder(input: z.infer<typeof directOrderSchema>, actor: Actor) {
  return transaction(async (tx) => {
    const customer = await tx.customer.findUnique({ where: { id: input.customerId }, select: { name: true, deliveryAddress: true, paymentTerms: true } });
    if (!customer) throw notFound("Customer");
    await assertNewPo(tx, input.customerId, input.customerPoNo);
    const { items, ...header } = input;
    if (input.discount > round2(items.reduce((t, i) => t + i.qty * i.unitPrice, 0))) throw badRequest("The discount is more than the order amount.");
    const lines = [];
    for (const [i, item] of items.entries()) lines.push({ lineNo: i + 1, productId: await productFor(tx, item), description: item.description, qty: item.qty, unitPrice: round2(item.unitPrice), estUnitCost: item.unitCost });
    const order = await tx.giftOrder.create({
      data: {
        ...header,
        companyId: await companyIdFor(input.companyId, tx),
        ...(await ownerOf(input.ownerId ?? actor.id, tx)),
        no: await nextDocNo(tx, DOC.ORDER, input.date),
        deliveryAddress: input.deliveryAddress ?? customer.deliveryAddress,
        paymentTerms: input.paymentTerms ?? customer.paymentTerms,
        createdBy: actor.id,
        items: { create: lines },
      },
    });
    await notify(tx, actor, { users: [order.ownerId], roles: ["BUSINESS_MANAGER", "GENERAL_MANAGER", "OWNER"] }, { type: "ORDER", title: `New order ${order.no} from ${customer.name}`, body: "Direct order. A manager has to release it before work starts.", href: `/gifts/orders/${order.id}` });
    return order;
  });
}

export const releaseSchema = z.object({ note: optionalText });

/**
 * A manager releases the order; only then goods are bought, delivered and billed. No quotation
 * was approved for a direct order, so its release follows the same rules: someone other than who
 * entered it, who can sign the stages its margin needs.
 */
export function releaseOrder(id: string, input: z.infer<typeof releaseSchema>, actor: Actor) {
  return transaction(async (tx) => {
    const order = await tx.giftOrder.findUnique({ where: { id }, include: { items: true, customer: { select: { name: true } } } });
    if (!order) throw notFound("Order");
    if (!isOpen(order.status)) throw badRequest("This order is closed.");
    if (order.releasedAt) throw badRequest("This order is already released.");
    if (!order.quotationId) {
      if (order.createdBy === actor.id && actor.role !== "OWNER") throw badRequest("You entered this direct order, so someone else has to release it.");
      const settings = await getGiftsSettings(tx);
      const lines = order.items.map((i) => ({ qty: i.qty, unitPrice: i.unitPrice, unitCost: i.estUnitCost }));
      if (lowMarginCount(lines, order.discount, settings.minMarginPct)) {
        await assertMaySign(tx, quotationStagesFor(settings.quotationApproval, lines, order.discount), actor, (who) => `This order is below the minimum margin. It needs the release of: ${who}.`);
      }
    }
    await recordApproval(tx, actor, { entityType: "GIFT_ORDER", entityId: id, action: "Release", decision: "DONE", reason: input.note });
    const released = await tx.giftOrder.update({ where: { id }, data: { releasedAt: new Date(), releasedBy: actor.name } });
    const drafted = (await getGiftsSettings(tx)).autoPurchase ? await draftPurchases(tx, id, actor) : [];
    const body = drafted.length ? `Purchase orders drafted: ${drafted.map((p) => p.no).join(", ")}. Check and release them.` : "Goods can be purchased now.";
    await notify(tx, actor, { users: [order.ownerId, order.createdBy], roles: ["PROCUREMENT_OFFICER"] }, { type: "ORDER", title: `Order ${order.no} for ${order.customer.name} is released`, body, href: `/gifts/orders/${id}` });
    return { ...released, drafted: drafted.map((p) => p.no) };
  });
}

/**
 * One purchase order per supplier chosen in sourcing, for what free stock does not cover. Lines
 * without a chosen offer are left for purchasing to buy by hand.
 */
async function draftPurchases(tx: Tx, orderId: string, actor: Actor) {
  const order = await tx.giftOrder.findUniqueOrThrow({ where: { id: orderId }, include: { items: { orderBy: { lineNo: "asc" } } } });
  if (!order.inquiryId) return [];
  const sourced = await tx.giftInquiryItem.findMany({ where: { inquiryId: order.inquiryId }, select: { productId: true, offers: { where: { isSelected: true }, orderBy: { createdAt: "asc" }, select: { supplierId: true, unitPrice: true, exchangeRate: true, allocatedQty: true } } } });
  const stock = new Map<string, number>();
  const bySupplier = new Map<string, z.infer<typeof orderPoSchema>["items"]>();
  for (const item of order.items) {
    if (!stock.has(item.productId)) stock.set(item.productId, await freeStock(tx, item.productId));
    const free = Math.min(stock.get(item.productId)!, num(item.qty));
    stock.set(item.productId, stock.get(item.productId)! - free);
    let toBuy = round4(num(item.qty) - free);
    for (const offer of sourced.find((s) => s.productId === item.productId)?.offers ?? []) {
      const qty = offer.allocatedQty === null ? toBuy : Math.min(toBuy, num(offer.allocatedQty));
      if (qty <= 0) continue;
      toBuy = round4(toBuy - qty);
      bySupplier.set(offer.supplierId, [...(bySupplier.get(offer.supplierId) ?? []), { orderItemId: item.id, qty, unitCost: supplierPrice(offer) }]);
    }
  }
  const drafted = [];
  const date = new Date(`${todayIso()}T00:00:00Z`);
  for (const [supplierId, items] of bySupplier) drafted.push(await orderPurchaseTx(tx, orderId, { supplierId, date, expectedDate: null, notes: null, items }, actor, true));
  return drafted;
}

/** On hand in all warehouses and not reserved for any order. */
async function freeStock(tx: Tx, productId: string) {
  const [moves, held] = await Promise.all([tx.stockMove.aggregate({ where: { productId }, _sum: { qty: true } }), tx.stockReservation.aggregate({ where: { productId }, _sum: { qty: true } })]);
  return Math.max(0, round4(num(moves._sum.qty) - num(held._sum.qty)));
}

// ─── Customer advance ────────────────────────────────────────────────────────

export const orderAdvanceSchema = z.object({
  date: dateField,
  amount: z.coerce.number().positive("Enter the amount"),
  method: z.enum(PAYMENT_METHODS),
  accountId: optionalUuid,
  reference: optionalText,
  notes: optionalText,
});

/** Money the customer pays ahead for this order. It is held as an advance and pays the order's invoices by itself. */
export async function receiveAdvance(orderId: string, input: z.infer<typeof orderAdvanceSchema>, actor: Actor) {
  const order = await loadOrder(orderId);
  if (!order) throw notFound("Order");
  if (!isOpen(order.status)) throw badRequest("This order is closed.");
  const { toPay } = invoiceState(order);
  if (input.amount > toPay + 0.009) throw badRequest(`Only ${toPay.toFixed(2)} of this order is still to be paid.`);
  return createReceipt({ ...input, customerId: order.customerId, companyId: order.companyId, giftOrderId: orderId, vatKept: 0, aitKept: 0, allocations: [] }, actor);
}

export const orderStatusSchema = z.object({ status: z.enum(["CLOSED", "CANCELLED", "REOPEN"]), reason: optionalText });

/**
 * Close (the open points from closeChecks need a reason), cancel (only before anything was
 * received, delivered or billed; needs a reason) or reopen a closed order. Reservations are
 * released on closing and cancelling.
 */
export function setOrderStatus(id: string, input: z.infer<typeof orderStatusSchema>, actor: Actor) {
  return transaction(async (tx) => {
    const order = await loadOrder(id, tx);
    if (!order) throw notFound("Order");
    if (input.status === "REOPEN") {
      if (order.status !== "CLOSED") throw badRequest("Only a closed order can be reopened.");
      await tx.giftOrder.update({ where: { id }, data: { status: "CONFIRMED", statusReason: input.reason } });
      await recordApproval(tx, actor, { entityType: "GIFT_ORDER", entityId: id, action: "Reopen", decision: "DONE", reason: input.reason });
      await refreshStatus(tx, id);
      return { id };
    }
    if (!isOpen(order.status)) throw badRequest("This order is already closed or cancelled.");
    if (input.status === "CANCELLED") {
      if (!input.reason) throw badRequest("Give the reason for cancelling.");
      const started = order.items.some((i) => {
        const p = progressOf(i);
        return p.receivedQty > 0 || p.deliveredQty > 0 || p.freeQty > 0 || p.invoicedQty > 0;
      });
      if (started) throw badRequest("Goods were received, delivered or billed on this order; it cannot be cancelled. Close it instead.");
      const openPos = order.purchaseOrders.filter((p) => p.status === "ORDERED" || p.status === "PENDING_APPROVAL");
      for (const po of openPos) {
        await tx.purchaseOrder.update({ where: { id: po.id }, data: { status: "CANCELLED", cancelReason: `Order ${order.no} cancelled: ${input.reason}` } });
        await cancelApproval(tx, { entityType: "PURCHASE_ORDER", entityId: po.id });
      }
      await notify(tx, actor, { users: [order.ownerId], roles: ["PROCUREMENT_OFFICER"] }, { type: "ORDER", title: `Order ${order.no} was cancelled`, body: input.reason, href: `/gifts/orders/${id}` });
    } else {
      const checks = closeChecks(order);
      if (checks.length && !input.reason) throw badRequest(`Open points remain (${checks.length}). Give the reason for closing anyway.`);
    }
    await releaseOrderReservations(tx, id);
    await recordApproval(tx, actor, { entityType: "GIFT_ORDER", entityId: id, action: input.status === "CLOSED" ? "Close" : "Cancel", decision: "DONE", reason: input.reason });
    return tx.giftOrder.update({ where: { id }, data: { status: input.status, statusReason: input.reason } });
  });
}

// ─── Purchase planning ───────────────────────────────────────────────────────

/** Demand per line less what is already bought, reserved or free in stock (blueprint §05). */
export async function purchasePlan(orderId: string, warehouseId: string) {
  const order = await loadOrder(orderId);
  if (!order) throw notFound("Order");
  // One query at a time: a transaction is a single connection.
  return transaction(async (tx) => {
    const rows = [];
    for (const item of order.items) {
      const p = progressOf(item);
      const balance = await stockBalance(tx, item.productId, warehouseId);
      const free = Math.max(0, round4(balance.qty - (await reservedQty(tx, item.productId, warehouseId))));
      const open = Math.max(0, p.orderedQty - p.deliveredQty - Math.max(p.purchasedQty - p.receivedQty, 0) - p.reservedQty);
      rows.push({ orderItemId: item.id, description: item.description, ...p, freeStock: free, toBuy: round4(Math.max(0, open - free)), toReserve: round4(Math.min(open, free)) });
    }
    return rows;
  });
}

export const orderPoSchema = z.object({
  supplierId: uuid,
  date: dateField,
  expectedDate: optionalDate,
  notes: optionalText,
  items: z.array(z.object({ orderItemId: uuid, qty: z.coerce.number().min(0), unitCost: z.coerce.number().min(0) })).min(1),
  /** VAT, discount, transport and the conditions on the paper. */
  terms: poTermsSchema.optional(),
});

/** One supplier PO for some lines of the order (an order can use many suppliers). */
export function createOrderPurchase(orderId: string, input: z.infer<typeof orderPoSchema>, actor: Actor) {
  return transaction((tx) => orderPurchaseTx(tx, orderId, input, actor));
}

async function orderPurchaseTx(tx: Tx, orderId: string, input: z.infer<typeof orderPoSchema>, actor: Actor, drafted = false) {
  const order = await tx.giftOrder.findUnique({ where: { id: orderId }, include: { items: true } });
  if (!order) throw notFound("Order");
  if (!isOpen(order.status)) throw badRequest("This order is closed.");
  const byId = new Map(order.items.map((i) => [i.id, i]));
  const lines = input.items.filter((l) => l.qty > 0);
  if (lines.length === 0) throw badRequest("Enter a quantity to buy.");
  const po = await createPurchaseOrderTx(
    tx,
    {
      ...input.terms,
      supplierId: input.supplierId,
      date: input.date,
      expectedDate: input.expectedDate,
      notes: input.notes,
      companyId: order.companyId,
      giftOrderId: orderId,
      items: lines.map((line) => {
        const item = byId.get(line.orderItemId);
        if (!item) throw badRequest("A line does not belong to this order.");
        return { productId: item.productId, description: item.description, qty: line.qty, unitCost: line.unitCost, giftOrderItemId: item.id };
      }),
    },
    actor,
    drafted,
  );
  await refreshStatus(tx, orderId);
  return po;
}

export const reserveSchema = z.object({
  warehouseId: uuid,
  items: z.array(z.object({ orderItemId: uuid, qty: z.coerce.number() })).min(1),
});

/** Reserve free stock for order lines (or release with a negative quantity). */
export function reserveForOrder(orderId: string, input: z.infer<typeof reserveSchema>) {
  return transaction(async (tx) => {
    const order = await tx.giftOrder.findUnique({ where: { id: orderId }, include: { items: { include: { deliveryItems: { select: { qty: true, freeQty: true } }, reservations: { select: { qty: true } } } } } });
    if (!order) throw notFound("Order");
    if (!isOpen(order.status)) throw badRequest("This order is closed.");
    assertReleased(order);
    for (const line of input.items.filter((l) => l.qty !== 0)) {
      const item = order.items.find((i) => i.id === line.orderItemId);
      if (!item) throw badRequest("A line does not belong to this order.");
      const need = num(item.qty) - paidQty(item.deliveryItems) - item.reservations.reduce((t, r) => t + num(r.qty), 0);
      if (line.qty > need + 1e-9) throw badRequest(`"${item.description}": only ${round4(Math.max(0, need))} more is needed.`);
      await reserve(tx, { orderItemId: item.id, productId: item.productId, warehouseId: input.warehouseId, qty: line.qty, label: item.description });
    }
    return { ok: true };
  });
}

// ─── Actual expenses ─────────────────────────────────────────────────────────

export const expenseSchema = z
  .object({
    orderItemId: optionalUuid,
    allocationBasis: z.enum(["VALUE", "QUANTITY"]).default("VALUE"),
    date: dateField,
    /** One of COST_TYPES, or a name typed by the user (with its `isDirect`). */
    type: requiredText("Cost type").pipe(z.string().max(60, "Use a shorter name for the cost")),
    isDirect: z.boolean().optional(),
    description: optionalText,
    supplierId: optionalUuid,
    /** The bill. Not asked when packaging is used from stock: it then costs its average price. */
    amount: amount.default(0),
    /** STOCK: packaging that is already in stock, nothing is paid. */
    paidFrom: z.enum(["PAYABLE", "CASH", "BANK", "STOCK"]),
    /** Account it is paid from, when it is not owed to a supplier. */
    accountId: optionalUuid,
    /** Cartons and packaging only: the item, where it is kept, what was bought and what this order uses. */
    productId: optionalUuid,
    warehouseId: optionalUuid,
    boughtQty: amount.default(0),
    usedQty: amount.default(0),
  })
  .refine((e) => e.paidFrom !== "PAYABLE" || e.supplierId, { message: "Choose the supplier to be paid", path: ["supplierId"] })
  .refine((e) => e.paidFrom === "STOCK" || e.amount > 0, { message: "Enter the amount", path: ["amount"] })
  .refine((e) => e.paidFrom !== "STOCK" || isStocked(e.type), { message: "Only cartons and packaging can be used from stock", path: ["paidFrom"] })
  .refine((e) => !isStocked(e.type) || e.productId, { message: "Choose the carton or packaging item", path: ["productId"] })
  .refine((e) => !isStocked(e.type) || e.warehouseId, { message: "Choose the warehouse", path: ["warehouseId"] })
  .refine((e) => !isStocked(e.type) || e.usedQty > 0, { message: "Enter the quantity used on this order", path: ["usedQty"] })
  .refine((e) => !isStocked(e.type) || e.paidFrom === "STOCK" || e.boughtQty > 0, { message: "Enter the quantity bought", path: ["boughtQty"] });

/**
 * An actual cost on the order. Direct costs (printing, transport, …) post to Direct costs, the
 * rest to Operating expenses, both under Corporate Gifts; credit Payable or the account it is paid from.
 * Cartons and packaging go through the stock: what is bought comes in, what the order uses goes out at
 * average cost, and only that part is a cost of the order. The rest stays in Inventory for other orders.
 */
export function addOrderExpense(orderId: string, input: z.infer<typeof expenseSchema>, actor: Actor) {
  return transaction(async (tx) => {
    const order = await tx.giftOrder.findUnique({ where: { id: orderId }, select: { id: true, no: true, status: true, releasedAt: true, companyId: true } });
    if (!order) throw notFound("Order");
    if (order.status === "CANCELLED") throw badRequest("This order is cancelled.");
    assertReleased(order);
    const no = await nextDocNo(tx, DOC.EXPENSE, input.date);
    const kind = costType(input.type, input.isDirect);
    const fromStock = input.paidFrom === "STOCK";
    const account = input.paidFrom === "PAYABLE" || input.paidFrom === "STOCK" ? null : await moneyAccount(tx, input.accountId, input.paidFrom);
    const { productId, warehouseId, boughtQty, usedQty, ...rest } = input;
    const bill = fromStock ? 0 : input.amount;
    const expense = await tx.giftOrderExpense.create({ data: { ...rest, ...kind, amount: bill, supplierId: fromStock ? null : input.supplierId, accountId: account?.id ?? null, no, orderId, createdBy: actor.id } });
    /** Value that came into stock and value that left it for this order. */
    let stocked = 0;
    let used = 0;
    let cost = bill;
    if (isStocked(kind.type)) {
      const product = await tx.product.findUnique({ where: { id: productId! }, select: { name: true } });
      if (!product) throw notFound("Packaging item");
      if (!(await tx.warehouse.findUnique({ where: { id: warehouseId! }, select: { id: true } }))) throw notFound("Warehouse");
      const move = { date: input.date, productId: productId!, warehouseId: warehouseId!, business: "CORPORATE_GIFTS" as const, sourceType: "GIFT_EXPENSE", sourceId: expense.id, sourceNo: no };
      const bought = fromStock ? 0 : boughtQty;
      if (bought > 0) {
        await lockStock(tx, productId!, warehouseId!);
        const unitCost = round4(bill / bought);
        await stockIn(tx, { ...move, qty: bought, unitCost });
        stocked = round2(bought * unitCost);
      }
      used = round2(usedQty * (await stockOut(tx, { ...move, qty: usedQty, label: product.name })));
      // The order takes what rounding the unit cost leaves of the bill.
      cost = round2(used + bill - stocked);
      await tx.giftOrderExpense.update({ where: { id: expense.id }, data: { amount: cost, productId, warehouseId, boughtQty: bought, boughtAmount: bill, usedQty } });
    }
    await post(tx, {
      date: input.date,
      business: "CORPORATE_GIFTS",
      companyId: order.companyId,
      memo: `${costTypeLabel(kind.type)} cost on ${order.no}${input.description ? `: ${input.description}` : ""}`,
      sourceType: "GIFT_EXPENSE",
      sourceId: expense.id,
      sourceNo: no,
      createdBy: actor.id,
      lines: [
        { account: kind.isDirect ? ACC.DIRECT_COSTS : ACC.OPERATING, debit: cost },
        { account: ACC.INVENTORY, debit: stocked },
        { account: ACC.INVENTORY, credit: used },
        ...(fromStock ? [] : [account ? { account: account.code, credit: bill } : { account: ACC.PAYABLE, credit: bill, partyType: "SUPPLIER" as const, partyId: input.supplierId! }]),
      ],
    });
    return { ...expense, amount: cost };
  });
}

/**
 * A wrong cost is taken back in the ledger on its own date; it no longer counts in the profit of the
 * order. Packaging it used goes back into stock, and what it bought leaves it again at the same prices.
 */
export function cancelOrderExpense(id: string, reason: string, actor: Actor) {
  return transaction(async (tx) => {
    const { count } = await tx.giftOrderExpense.updateMany({ where: { id, cancelledAt: null }, data: { cancelledAt: new Date(), cancelReason: reason } });
    const expense = await tx.giftOrderExpense.findUnique({ where: { id } });
    if (!expense) throw notFound("Order cost");
    if (!count) throw badRequest("This cost is already cancelled.");
    if (expense.productId && expense.warehouseId) {
      const { productId, warehouseId } = expense;
      await lockStock(tx, productId, warehouseId);
      const moves = await tx.stockMove.findMany({ where: { sourceType: "GIFT_EXPENSE", sourceId: id } });
      await tx.stockMove.createMany({ data: moves.map((m) => ({ date: m.date, productId, warehouseId, qty: -num(m.qty), unitCost: m.unitCost, business: m.business, sourceType: "GIFT_EXPENSE_CANCEL", sourceId: id, sourceNo: m.sourceNo })) });
      const left = await stockBalance(tx, productId, warehouseId);
      const free = round4(left.qty - (await reservedQty(tx, productId, warehouseId)));
      if (num(expense.boughtQty) > 0 && (free < 0 || left.value < -1 || (left.qty === 0 && left.value > 1))) {
        throw badRequest("Some of what was bought with this cost is already used elsewhere. Cancel those costs first, or correct the quantity under Inventory › Adjustments.");
      }
    }
    await reverse(tx, "GIFT_EXPENSE", id, expense.date, actor.id);
    await recordApproval(tx, actor, { entityType: "GIFT_ORDER", entityId: expense.orderId, action: `Cancel cost ${expense.no}`, decision: "APPROVED", reason });
    return expense;
  });
}

// ─── Delivery (challan) ──────────────────────────────────────────────────────

export const deliverySchema = z.object({
  date: dateField,
  warehouseId: uuid,
  receivedBy: optionalText,
  vehicleNo: optionalText,
  podRef: optionalText,
  notes: optionalText,
  /** `freeQty`: extra pieces on top, as a gift to the customer. */
  items: z.array(z.object({ orderItemId: uuid, qty: z.coerce.number().min(0), freeQty: z.coerce.number().min(0).default(0) })).min(1),
});

/**
 * Partial or full delivery, with extra pieces given free where wanted: they leave the stock and
 * their cost is on the order, but they are never billed. Uses the line's own reservation first, then free stock. Goods
 * leave at the warehouse's weighted-average cost, as every stock issue does. Dr Cost of goods sold, Cr Inventory.
 * With automatic invoices on (Settings), what is delivered and not billed yet is invoiced at once.
 */
export function createDelivery(orderId: string, input: z.infer<typeof deliverySchema>, actor: Actor) {
  return transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "GiftOrder" WHERE "id" = ${orderId} FOR UPDATE`;
    const order = await tx.giftOrder.findUnique({
      where: { id: orderId },
      include: {
        customer: { select: { name: true } },
        items: {
          include: {
            deliveryItems: { select: { qty: true, freeQty: true } },
            reservations: { where: { warehouseId: input.warehouseId }, select: { qty: true } },
          },
        },
      },
    });
    if (!order) throw notFound("Order");
    if (!isOpen(order.status)) throw badRequest("This order is closed.");
    assertReleased(order);
    const lines = input.items.filter((l) => l.qty > 0 || l.freeQty > 0);
    if (lines.length === 0) throw badRequest("Enter the quantity to deliver.");
    const no = await nextDocNo(tx, DOC.DELIVERY, input.date);
    const { items: _items, ...header } = input;
    const delivery = await tx.giftDelivery.create({ data: { ...header, no, orderId, createdBy: actor.id } });
    let cogs = 0;
    for (const line of lines) {
      const item = order.items.find((i) => i.id === line.orderItemId);
      if (!item) throw badRequest("A line does not belong to this order.");
      const open = num(item.qty) - paidQty(item.deliveryItems);
      if (line.qty > open + 1e-9) throw badRequest(`"${item.description}": only ${round4(open)} left to deliver. Give more as free extra.`);
      const qty = round4(line.qty + line.freeQty);
      const unitCost = await stockOut(tx, {
        date: input.date,
        productId: item.productId,
        warehouseId: input.warehouseId,
        qty,
        business: "CORPORATE_GIFTS",
        sourceType: "GIFT_DELIVERY",
        sourceId: delivery.id,
        sourceNo: no,
        label: item.description,
        forOrderItemId: item.id,
      });
      const held = item.reservations.reduce((t, r) => t + num(r.qty), 0);
      if (held > 0) await reserve(tx, { orderItemId: item.id, productId: item.productId, warehouseId: input.warehouseId, qty: -Math.min(held, qty), label: item.description });
      await tx.giftDeliveryItem.create({ data: { deliveryId: delivery.id, orderItemId: item.id, qty, freeQty: line.freeQty, unitCost } });
      cogs += qty * unitCost;
    }
    await post(tx, {
      date: input.date,
      business: "CORPORATE_GIFTS",
      companyId: order.companyId,
      memo: `Delivery ${no} for ${order.no}`,
      sourceType: "GIFT_DELIVERY",
      sourceId: delivery.id,
      sourceNo: no,
      createdBy: actor.id,
      lines: [
        { account: ACC.COGS, debit: round2(cogs) },
        { account: ACC.INVENTORY, credit: round2(cogs) },
      ],
    });
    await refreshStatus(tx, orderId);
    const invoice = (await getGiftsSettings(tx)).autoInvoice ? await invoiceDelivered(tx, orderId, input.date, actor) : null;
    const body = `Challan ${no}. ${invoice ? `Invoice ${invoice.no} was made for it.` : "The delivered quantity can be invoiced."}`;
    await notify(tx, actor, { users: [order.ownerId], roles: ["ACCOUNTS_OFFICER"] }, { type: "DELIVERY", title: `Order ${order.no} delivered to ${order.customer.name}`, body, href: `/gifts/orders/${orderId}` });
    return { ...delivery, invoice: invoice && { id: invoice.id, no: invoice.no } };
  });
}

/** Bills what was delivered and is on no invoice yet. */
async function invoiceDelivered(tx: Tx, orderId: string, date: Date, actor: Actor) {
  const items = (await lineQuantities(tx, orderId)).map((i) => ({ orderItemId: i.id, qty: round4(Math.max(0, i.deliveredQty - i.invoicedQty)), price: i.unitPrice }));
  if (!items.some((i) => i.qty > 0 && i.price > 0)) return null;
  return createInvoiceTx(tx, orderId, { date, dueDate: null, discountReason: null, notes: null, items: items.map(({ price: _p, ...i }) => i) }, actor);
}

export async function getDelivery(id: string) {
  const delivery = await db().giftDelivery.findUnique({
    where: { id },
    include: {
      warehouse: { select: { name: true } },
      order: { select: { id: true, no: true, customerPoNo: true, deliveryAddress: true, company: COMPANY_PRINT, customer: { select: { name: true, billingAddress: true, deliveryAddress: true, phone: true } } } },
      items: { include: { orderItem: { select: { description: true, lineNo: true, qty: true, product: { select: { unit: true } } } } } },
    },
  });
  if (!delivery) throw notFound("Delivery");
  return delivery;
}

export function listDeliveries() {
  return db().giftDelivery.findMany({
    orderBy: { createdAt: "desc" },
    include: { order: { select: { id: true, no: true, customerPoNo: true, purchaseOrders: PO_NOS, company: COMPANY_NAME, customer: { select: { name: true } } } }, warehouse: { select: { name: true } }, items: { select: { qty: true } } },
  });
}

// ─── Invoice ─────────────────────────────────────────────────────────────────

export const invoiceSchema = z.object({
  date: dateField,
  dueDate: optionalDate,
  /** Left out: this invoice's share of the discount agreed on the order. */
  discount: z.coerce.number().min(0).optional(),
  /** Why more than the agreed discount is given. */
  discountReason: optionalText,
  notes: optionalText,
  items: z.array(z.object({ orderItemId: uuid, qty: z.coerce.number().min(0) })).min(1),
});

/**
 * Bills some quantity of some lines at the order price with the order's VAT. A line can never
 * be billed beyond its ordered quantity (no duplicate billing). A discount above what is left
 * of the agreed one needs the finance approval right and a reason, like a credit note.
 * Dr Accounts receivable (customer), Cr Sales, Cr VAT payable. Advances received for the order
 * are used on it at once.
 */
export function createInvoice(orderId: string, input: z.infer<typeof invoiceSchema>, actor: Actor) {
  return transaction((tx) => createInvoiceTx(tx, orderId, input, actor));
}

async function createInvoiceTx(tx: Tx, orderId: string, input: z.infer<typeof invoiceSchema>, actor: Actor) {
  // Two invoices at the same moment must not both bill the same quantity or discount.
  await tx.$queryRaw`SELECT "id" FROM "GiftOrder" WHERE "id" = ${orderId} FOR UPDATE`;
  const order = await tx.giftOrder.findUnique({
    where: { id: orderId },
    include: { customer: { select: { creditDays: true } }, invoices: { where: { status: { not: "CANCELLED" } }, select: { discount: true } }, items: { include: { invoiceItems: { select: { qty: true, invoice: { select: { status: true } } } } } } },
  });
  if (!order) throw notFound("Order");
  if (order.status === "CANCELLED") throw badRequest("This order is cancelled.");
  assertReleased(order);
  const lines = input.items.filter((l) => l.qty > 0);
  if (lines.length === 0) throw badRequest("Enter the quantity to bill.");
  const items = lines.map((line) => {
    const item = order.items.find((i) => i.id === line.orderItemId);
    if (!item) throw badRequest("A line does not belong to this order.");
    const billed = item.invoiceItems.filter((i) => i.invoice.status !== "CANCELLED").reduce((t, i) => t + num(i.qty), 0);
    const open = num(item.qty) - billed;
    if (line.qty > open + 1e-9) throw badRequest(`"${item.description}": only ${round4(open)} left to bill.`);
    return { orderItemId: item.id, description: item.description, qty: line.qty, unitPrice: item.unitPrice, amount: round2(line.qty * num(item.unitPrice)) };
  });
  const subtotal = round2(items.reduce((t, i) => t + i.amount, 0));
  const billing = new Map<string, number>();
  for (const l of lines) billing.set(l.orderItemId, (billing.get(l.orderItemId) ?? 0) + l.qty);
  const completes = order.items.every((i) => {
    const billed = i.invoiceItems.filter((x) => x.invoice.status !== "CANCELLED").reduce((t, x) => t + num(x.qty), 0);
    return billed + (billing.get(i.id) ?? 0) + 1e-9 >= num(i.qty);
  });
  const alreadyGiven = order.invoices.reduce((t, i) => t + num(i.discount), 0);
  const discount =
    input.discount ??
    invoiceDiscount({ orderDiscount: num(order.discount), orderSubtotal: orderTotals(order).subtotal, alreadyGiven, amount: subtotal, completes });
  if (discount > subtotal) throw badRequest("The discount is more than the invoice amount.");
  const agreed = discountLeft(num(order.discount), alreadyGiven);
  const extra = discount > agreed + 0.009;
  if (extra && !can(actor.role, "finance:approve")) throw new AppError(403, "FORBIDDEN", `Only ${agreed.toFixed(2)} of the agreed discount is left. The owner or general manager must issue an invoice with a larger one.`);
  if (extra && !input.discountReason) throw badRequest("Give the reason for the extra discount.");
  const net = round2(subtotal - discount);
  const vatPct = num(order.vatPct);
  const vatAmount = round2((net * vatPct) / 100);
  const total = round2(net + vatAmount);
  const dueDate = input.dueDate ?? new Date(input.date.getTime() + (order.creditDays ?? order.customer.creditDays) * 86_400_000);
  const no = await nextDocNo(tx, DOC.INVOICE, input.date);
  const invoice = await tx.giftInvoice.create({
    data: { no, date: input.date, dueDate, orderId, customerId: order.customerId, companyId: order.companyId, subtotal, discount, vatPct, vatAmount, total, notes: input.notes, createdBy: actor.id, items: { create: items } },
  });
  if (extra) {
    await recordApproval(tx, actor, { entityType: "GIFT_INVOICE", entityId: invoice.id, action: `Extra discount ${round2(discount - agreed).toFixed(2)}`, decision: "APPROVED", reason: input.discountReason });
  }
  await post(tx, {
    date: input.date,
    business: "CORPORATE_GIFTS",
    companyId: order.companyId,
    memo: `Invoice ${no} for ${order.no}`,
    sourceType: "GIFT_INVOICE",
    sourceId: invoice.id,
    sourceNo: no,
    createdBy: actor.id,
    lines: [
      { account: ACC.RECEIVABLE, debit: total, partyType: "CUSTOMER", partyId: order.customerId },
      { account: ACC.SALES, credit: net },
      { account: ACC.VAT_PAYABLE, credit: vatAmount },
    ],
  });
  await applyOrderAdvances(tx, orderId, input.date, actor);
  return tx.giftInvoice.findUniqueOrThrow({ where: { id: invoice.id } });
}

export const lineQtySchema = z.object({ orderItemId: uuid, qty: positiveQty });
export const reasonSchema = z.object({ reason: requiredText("Reason") });
