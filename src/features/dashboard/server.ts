import { listOrders } from "@/features/gifts/server/orders";
import { listReminders } from "@/features/gifts/server/reminders";
import { listQuotations } from "@/features/gifts/server/quotations";
import { receivableAging, payableAging } from "@/features/finance/server";
import { ACC } from "@/lib/accounting";
import { num, round2 } from "@/lib/money";
import { can } from "@/lib/permissions";
import { db } from "@/lib/prisma/client";

export interface DashboardFilter {
  from: Date;
  to: Date;
  customerId?: string;
  ownerId?: string;
  /** Last day of the 6-month trend (default: `to`). */
  trendTo?: Date;
}

const BUSINESS = "CORPORATE_GIFTS" as const;

const inRange = (d: Date | string, f: DashboardFilter) => {
  const t = new Date(d).getTime();
  return t >= f.from.getTime() && t <= f.to.getTime();
};

/**
 * Corporate Gifts dashboard (blueprint §07): sales pipeline, order fulfilment, profitability,
 * finance and inventory, filterable by date range, customer and employee (inquiry owner).
 * Cost, margin and money figures are left out for roles without profit / finance rights.
 */
export async function dashboard(filter: DashboardFilter, role: string) {
  const today = new Date(new Date().toISOString().slice(0, 10));
  const showProfit = can(role, "profit:view");
  const showFinance = can(role, "finance:view");

  const inquiries = await db().giftInquiry.findMany({
    where: { customerId: filter.customerId, ownerId: filter.ownerId },
    select: { id: true, status: true, date: true, dueDate: true, customerId: true, ownerId: true, ownerName: true },
  });
  const ownerInquiryIds = filter.ownerId ? new Set(inquiries.map((i) => i.id)) : null;
  const keep = (row: { customer: { id: string }; inquiryId?: string | null }) =>
    (!filter.customerId || row.customer.id === filter.customerId) && (!ownerInquiryIds || (row.inquiryId && ownerInquiryIds.has(row.inquiryId)));

  const [quotationsAll, ordersAll, due] = await Promise.all([
    listQuotations(),
    listOrders(),
    listReminders({ customerId: filter.customerId, ownerId: filter.ownerId, days: 7 }),
  ]);
  const quotations = quotationsAll.filter((q) => keep({ customer: q.customer, inquiryId: q.inquiryId }));
  const orders = ordersAll.filter((o) => (!filter.customerId || o.customer.id === filter.customerId) && (!filter.ownerId || o.owner?.id === filter.ownerId));

  // ── Sales pipeline
  const periodInquiries = inquiries.filter((i) => inRange(i.date, filter));
  const { received, pending, submitted, won, lost, winRate } = countByResult(periodInquiries);
  const owners = new Map<string, { name: string; rows: typeof inquiries }>();
  for (const i of periodInquiries) {
    const owner = owners.get(i.ownerId ?? "") ?? { name: i.ownerName ?? "Not assigned", rows: [] };
    owner.rows.push(i);
    owners.set(i.ownerId ?? "", owner);
  }
  const openQuotes = quotations.filter((q) => q.status === "SENT" || q.status === "APPROVED" || q.status === "PENDING_APPROVAL");
  const pipeline = {
    openInquiries: inquiries.filter((i) => i.status === "NEW" || i.status === "SOURCING" || i.status === "QUOTED").length,
    received,
    pending,
    submitted,
    won,
    lost,
    byEmployee: [...owners.entries()].map(([id, o]) => ({ id, name: o.name, ...countByResult(o.rows) })).sort((a, b) => b.received - a.received),
    openQuotationValue: round2(openQuotes.reduce((t, q) => t + q.net, 0)),
    openQuotations: openQuotes.length,
    pendingApproval: quotations.filter((q) => q.status === "PENDING_APPROVAL").length,
    conversionRate: winRate,
    followUpsDue: due.followUps.filter((r) => r.daysLate !== null && r.daysLate >= 0).length,
    quotesOverdue: inquiries.filter((i) => (i.status === "NEW" || i.status === "SOURCING") && i.dueDate && i.dueDate < today).length,
  };

  // ── Fulfilment
  const live = orders.filter((o) => o.status !== "CLOSED" && o.status !== "CANCELLED");
  const overduePos = await db().purchaseOrder.count({ where: { business: BUSINESS, status: { in: ["ORDERED", "PARTIALLY_RECEIVED"] }, expectedDate: { lt: today }, ...(filter.customerId ? { giftOrder: { customerId: filter.customerId } } : {}) } });
  const fulfilment = {
    withRfq: live.filter((o) => !o.direct).length,
    direct: live.filter((o) => o.direct).length,
    toRelease: live.filter((o) => !o.released && o.status !== "DELIVERED").length,
    confirmed: live.filter((o) => o.status === "CONFIRMED").length,
    inProcurement: live.filter((o) => o.status === "IN_PROCUREMENT").length,
    partiallyDelivered: live.filter((o) => o.status === "PARTIALLY_DELIVERED").length,
    deliveredNotClosed: live.filter((o) => o.status === "DELIVERED").length,
    lateDeliveries: live.filter((o) => o.deliveryDate && new Date(o.deliveryDate) < today && o.deliveredPct < 100).length,
    overduePurchaseOrders: overduePos,
    pendingApprovalPos: await db().purchaseOrder.count({ where: { business: BUSINESS, status: "PENDING_APPROVAL" } }),
  };

  // ── Dates coming up (next 7 days) and missed
  const tally = (rows: { daysLate: number | null }[]) => ({ count: rows.length, late: rows.filter((r) => (r.daysLate ?? 0) > 0).length });
  const reminders = { deliveries: tally(due.deliveries), bills: tally(due.bills), payments: tally(due.payments), followUps: tally(due.followUps) };

  // ── Profitability (orders dated in the period)
  const periodOrders = orders.filter((o) => inRange(o.date, filter) && o.status !== "CANCELLED");
  const byCustomer = new Map<string, { id: string; name: string; estProfit: number; grossProfit: number; revenue: number; orders: number }>();
  for (const o of periodOrders) {
    const row = byCustomer.get(o.customer.id) ?? { id: o.customer.id, name: o.customer.name, estProfit: 0, grossProfit: 0, revenue: 0, orders: 0 };
    row.estProfit = round2(row.estProfit + o.profit.estProfit);
    row.grossProfit = round2(row.grossProfit + o.profit.grossProfit);
    row.revenue = round2(row.revenue + o.profit.revenue);
    row.orders += 1;
    byCustomer.set(o.customer.id, row);
  }
  const profitability = showProfit
    ? {
        orders: periodOrders.length,
        orderValue: round2(periodOrders.reduce((t, o) => t + o.net, 0)),
        estProfit: round2(periodOrders.reduce((t, o) => t + o.profit.estProfit, 0)),
        revenue: round2(periodOrders.reduce((t, o) => t + o.profit.revenue, 0)),
        grossProfit: round2(periodOrders.reduce((t, o) => t + o.profit.grossProfit, 0)),
        contribution: round2(periodOrders.reduce((t, o) => t + o.profit.contribution, 0)),
        variance: round2(periodOrders.reduce((t, o) => t + o.profit.variance, 0)),
        byCustomer: [...byCustomer.values()].sort((a, b) => b.grossProfit - a.grossProfit).slice(0, 8),
        trend: await monthlyTrend(filter.trendTo ?? filter.to),
      }
    : null;

  // ── Finance (from the ledger)
  let finance = null;
  if (showFinance) {
    const balanceOf = async (codes: string[]) => {
      const agg = await db().journalLine.aggregate({ where: { business: BUSINESS, account: { code: { in: codes } } }, _sum: { debit: true, credit: true } });
      return round2(num(agg._sum.debit) - num(agg._sum.credit));
    };
    const [ar, ap] = await Promise.all([receivableAging(today, BUSINESS), payableAging(today, BUSINESS)]);
    finance = {
      cash: await balanceOf([ACC.CASH]),
      bank: await balanceOf([ACC.BANK, ACC.MOBILE_BANKING]),
      receivables: round2(ar.rows.reduce((t, r) => t + r.total, 0)),
      overdueReceivables: round2(ar.rows.reduce((t, r) => t + r.buckets.slice(1).reduce((s, b) => s + b, 0), 0)),
      customerAdvances: -(await balanceOf([ACC.CUSTOMER_ADVANCES])),
      payables: -(await balanceOf([ACC.PAYABLE])),
      overduePayables: round2(ap.rows.reduce((t, r) => t + r.buckets.slice(2).reduce((s, b) => s + b, 0), 0)),
      topDebtors: ar.rows.slice(0, 5).map((r) => ({ id: r.id, name: r.name, total: r.total, overdue: round2(r.buckets.slice(1).reduce((s, b) => s + b, 0)) })),
    };
  }

  // ── Inventory
  const [stockValue, reserved] = await Promise.all([
    db().$queryRaw<{ value: unknown; qty: unknown }[]>`SELECT COALESCE(SUM(qty * "unitCost"), 0) AS value, COALESCE(SUM(qty), 0) AS qty FROM "StockMove"`,
    db().stockReservation.aggregate({ _sum: { qty: true } }),
  ]);
  const inventory = {
    stockValue: showProfit || showFinance ? round2(num(stockValue[0]?.value)) : null,
    unitsOnHand: round2(num(stockValue[0]?.qty)),
    unitsReserved: round2(num(reserved._sum.qty)),
    movementsInPeriod: await db().stockMove.count({ where: { date: { gte: filter.from, lte: filter.to } } }),
  };

  return { pipeline, fulfilment, reminders, profitability, finance, inventory, showProfit, showFinance };
}

/** Inquiries (RFQs) by where they stand now: received = pending + submitted + won + lost. */
function countByResult(rows: { status: string }[]) {
  const count = (...statuses: string[]) => rows.filter((r) => statuses.includes(r.status)).length;
  const [won, lost] = [count("WON"), count("LOST")];
  return { received: rows.length, pending: count("NEW", "SOURCING"), submitted: count("QUOTED"), won, lost, winRate: won + lost > 0 ? Math.round((won / (won + lost)) * 100) : null };
}

/** Corporate Gifts revenue and gross profit by month from the ledger (last 6 months to `to`). */
async function monthlyTrend(to: Date) {
  const start = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() - 5, 1));
  const rows = await db().$queryRaw<{ month: string; revenue: unknown; cogs: unknown }[]>`
    SELECT to_char(e.date, 'YYYY-MM') AS month,
      SUM(CASE WHEN a.code IN ('4100','4190') THEN l.credit - l.debit ELSE 0 END) AS revenue,
      SUM(CASE WHEN a.code IN ('5100','5110') THEN l.debit - l.credit ELSE 0 END) AS cogs
    FROM "JournalLine" l JOIN "JournalEntry" e ON e.id = l."entryId" JOIN "Account" a ON a.id = l."accountId"
    WHERE e.date >= ${start} AND e.date <= ${to} AND l.business = ${BUSINESS}::"Business"
    GROUP BY 1 ORDER BY 1`;
  const out: { month: string; revenue: number; grossProfit: number }[] = [];
  for (let i = 0; i < 6; i++) {
    const d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1));
    const key = d.toISOString().slice(0, 7);
    const row = rows.find((r) => r.month === key);
    const revenue = round2(num(row?.revenue));
    out.push({ month: key, revenue, grossProfit: round2(revenue - num(row?.cogs)) });
  }
  return out;
}
