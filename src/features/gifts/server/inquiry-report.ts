import { round2 } from "@/lib/money";
import { db } from "@/lib/prisma/client";
import { lostAction, lostReasonOf } from "@/lib/lost-reasons";
import { todayIso, toDateInput } from "@/lib/validation";
import { orderTotals } from "./orders";
import { quotationTotals, SENT_EVENT } from "./quotations";

const DAY = 86_400_000;
/** Versions the customer has seen, or that replaced one they had seen. */
const GIVEN = ["SENT", "ACCEPTED", "REJECTED", "EXPIRED", "SUPERSEDED"] as const;
const isPending = (status: string) => status === "NEW" || status === "SOURCING";

const SELECT = {
  id: true,
  no: true,
  date: true,
  dueDate: true,
  followUpDate: true,
  status: true,
  lostReason: true,
  ownerId: true,
  ownerName: true,
  customer: { select: { id: true, name: true } },
  quotations: { where: { status: { in: [...GIVEN] } }, orderBy: { createdAt: "desc" as const }, take: 1, select: { no: true, discount: true, vatPct: true, items: { select: { qty: true, unitPrice: true, unitCost: true } } } },
  orders: { where: { status: { not: "CANCELLED" as const } }, select: { discount: true, vatPct: true, items: { select: { qty: true, unitPrice: true } } } },
};

function readInquiries(where: { date?: { gte: Date; lte: Date }; customerId?: string; ownerId?: string }) {
  return db()
    .giftInquiry.findMany({ where, orderBy: [{ date: "desc" }, { no: "desc" }], select: SELECT })
    .then((rows) =>
      rows.map(({ quotations, orders, ...row }) => ({
        ...row,
        // Before VAT: the last price given to the customer, and what they ordered.
        quotedValue: quotations[0] && !isPending(row.status) ? quotationTotals(quotations[0]).net : null,
        orderValue: orders.length ? round2(orders.reduce((t, o) => t + orderTotals(o).net, 0)) : null,
      })),
    );
}
type Row = Awaited<ReturnType<typeof readInquiries>>[number];

function sums(rows: Row[]) {
  const count = (test: (r: Row) => boolean) => rows.filter(test).length;
  const [won, lost] = [count((r) => r.status === "WON"), count((r) => r.status === "LOST")];
  return {
    received: rows.length,
    pending: count((r) => isPending(r.status)),
    quoted: count((r) => r.status === "QUOTED"),
    won,
    lost,
    winRate: won + lost > 0 ? Math.round((won / (won + lost)) * 100) : null,
    quotedValue: round2(rows.reduce((t, r) => t + (r.quotedValue ?? 0), 0)),
    orderValue: round2(rows.reduce((t, r) => t + (r.orderValue ?? 0), 0)),
  };
}

function groupBy(rows: Row[], of: (r: Row) => { id: string; name: string }) {
  const map = new Map<string, { id: string; name: string; rows: Row[] }>();
  for (const row of rows) {
    const { id, name } = of(row);
    const group = map.get(id) ?? { id, name, rows: [] };
    group.rows.push(row);
    map.set(id, group);
  }
  return [...map.values()].map((g) => ({ id: g.id, name: g.name, ...sums(g.rows) })).sort((a, b) => b.received - a.received || a.name.localeCompare(b.name));
}

const byEmployee = (rows: Row[]) => groupBy(rows, (r) => ({ id: r.ownerId ?? "", name: r.ownerName ?? "Not assigned" }));

/** Results of the inquiries dated in a period: per employee, per customer and why some were lost. */
export async function inquiryReport(filter: { from: Date; to: Date; customerId?: string; ownerId?: string }) {
  const rows = await readInquiries({ date: { gte: filter.from, lte: filter.to }, customerId: filter.customerId, ownerId: filter.ownerId });
  const lost = rows.filter((r) => r.status === "LOST");
  const reasons = new Map<string, { name: string; count: number; value: number; inquiries: { id: string; no: string; customer: string; reason: string | null }[] }>();
  for (const r of lost) {
    const name = lostReasonOf(r.lostReason);
    const reason = reasons.get(name) ?? { name, count: 0, value: 0, inquiries: [] };
    reason.count += 1;
    reason.value = round2(reason.value + (r.quotedValue ?? 0));
    reason.inquiries.push({ id: r.id, no: r.no, customer: r.customer.name, reason: r.lostReason });
    reasons.set(name, reason);
  }
  return {
    totals: sums(rows),
    employees: byEmployee(rows),
    customers: groupBy(rows, (r) => r.customer),
    reasons: [...reasons.values()].sort((a, b) => b.count - a.count || b.value - a.value).map((r) => ({ ...r, pct: Math.round((r.count / lost.length) * 100), action: lostAction(r.name) })),
    rows,
  };
}

/** A day in Bangladesh (UTC+6) as moments in time. */
const dhakaDay = (day: string) => {
  const start = new Date(`${day}T00:00:00+06:00`);
  return { gte: start, lt: new Date(start.getTime() + DAY) };
};

/** One day's quotation work: inquiries received that day, and quotations sent that day (also for earlier inquiries). */
export async function dailyReport(day: string, ownerId?: string) {
  const date = new Date(`${day}T00:00:00Z`);
  const [received, events, sameDate] = await Promise.all([
    readInquiries({ date: { gte: date, lte: date }, ownerId }),
    db().approvalEvent.findMany({ where: { entityType: "GIFT_QUOTATION", action: SENT_EVENT, at: dhakaDay(day) }, select: { entityId: true } }),
    // Quotations sent before sending was recorded count on their own date.
    db().giftQuotation.findMany({ where: { date, status: { in: ["SENT", "ACCEPTED", "REJECTED", "EXPIRED"] } }, select: { id: true } }),
  ]);
  const recorded = new Set((await db().approvalEvent.findMany({ where: { entityType: "GIFT_QUOTATION", action: SENT_EVENT, entityId: { in: sameDate.map((q) => q.id) } }, select: { entityId: true } })).map((e) => e.entityId));
  const ids = [...new Set([...events.map((e) => e.entityId), ...sameDate.map((q) => q.id).filter((id) => !recorded.has(id))])];
  const sent = await db().giftQuotation.findMany({
    where: { id: { in: ids }, ...(ownerId ? { inquiry: { ownerId } } : {}) },
    orderBy: [{ no: "asc" }, { revision: "asc" }],
    select: { id: true, no: true, revision: true, discount: true, vatPct: true, customer: { select: { name: true } }, inquiry: { select: { id: true, no: true, date: true, ownerId: true, ownerName: true } }, items: { select: { qty: true, unitPrice: true, unitCost: true } } },
  });
  const quotations = sent.map(({ items, discount, vatPct, ...q }) => ({ ...q, value: quotationTotals({ items, discount, vatPct }).net }));
  const answered = received.filter((r) => r.quotedValue !== null).length;

  const people = new Map<string, { id: string; name: string; received: number; pending: number; sent: number; value: number }>();
  const person = (id: string | null, name: string | null) => {
    const row = people.get(id ?? "") ?? { id: id ?? "", name: name ?? "Not assigned", received: 0, pending: 0, sent: 0, value: 0 };
    people.set(row.id, row);
    return row;
  };
  for (const r of received) {
    const p = person(r.ownerId, r.ownerName);
    p.received += 1;
    if (isPending(r.status)) p.pending += 1;
  }
  for (const q of quotations) {
    const p = person(q.inquiry.ownerId, q.inquiry.ownerName);
    p.sent += 1;
    p.value = round2(p.value + q.value);
  }
  return {
    day,
    isToday: day === todayIso(),
    totals: {
      received: received.length,
      answered,
      pending: received.filter((r) => isPending(r.status)).length,
      sent: quotations.length,
      value: round2(quotations.reduce((t, q) => t + q.value, 0)),
      answeredPct: received.length ? Math.round((answered / received.length) * 100) : null,
    },
    employees: [...people.values()].sort((a, b) => b.received + b.sent - (a.received + a.sent) || a.name.localeCompare(b.name)),
    received: received.map((r) => ({ id: r.id, no: r.no, customer: r.customer.name, owner: r.ownerName, status: r.status, dueDate: r.dueDate ? toDateInput(r.dueDate) : null, value: r.quotedValue })),
    quotations,
  };
}
