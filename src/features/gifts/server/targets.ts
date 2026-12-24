import { z } from "zod";
import { dashboard } from "@/features/dashboard/server";
import { round2 } from "@/lib/money";
import { db } from "@/lib/prisma/client";
import { amount, todayIso } from "@/lib/validation";

const KEY = "giftTargets";
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Choose a month");
const target = z.object({ orderValue: amount, profit: amount });
type Target = z.infer<typeof target>;
interface Targets {
  /** For every month without its own target. 0 = no target. */
  default: Target;
  months: Record<string, Target>;
}

/** month null = the default for every month; remove = the month uses the default again. */
export const targetSchema = z.union([z.object({ month, remove: z.literal(true) }), target.extend({ month: month.nullable() })]);

async function readTargets(client: Pick<ReturnType<typeof db>, "setting"> = db()): Promise<Targets> {
  const row = await client.setting.findUnique({ where: { key: KEY } });
  return { default: { orderValue: 0, profit: 0 }, months: {}, ...((row?.value as object | undefined) ?? {}) };
}

export async function saveTarget(input: z.infer<typeof targetSchema>) {
  return db().$transaction(async (tx) => {
    const current = await readTargets(tx);
    const months = { ...current.months };
    let base = current.default;
    if ("remove" in input) delete months[input.month];
    else {
      const value = { orderValue: input.orderValue, profit: input.profit };
      if (input.month) months[input.month] = value;
      else base = value;
    }
    const value = { default: base, months };
    await tx.setting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
    return value;
  });
}

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));

interface Metric {
  name: string;
  /** 0 (bad) to 100 (good). */
  score: number;
  reason: string;
  advice: string;
}

const CLAMP = (n: number) => Math.round(Math.max(0, Math.min(100, n)));
const taka = (n: number) => `BDT ${Math.round(n).toLocaleString("en-IN")}`;

/**
 * How the business stands today, from the ERP's own figures. Each point scores 0 to 100 and the
 * condition is their average: 70 and above good, 45 and above average, else bad. Points without
 * figures (no target, nobody owes money, …) are left out instead of guessed.
 */
export function conditionOf(d: Awaited<ReturnType<typeof dashboard>>, winRate: number | null, now: { orderValue: number; profit: number; target: Target; part: number }) {
  const metrics: Metric[] = [];
  const add = (name: string, score: number, reason: string, advice: string) => metrics.push({ name, score: CLAMP(score), reason, advice });
  // A month that has just begun is measured against its elapsed part.
  const against = (name: string, value: number, full: number, advice: string) => {
    if (full > 0) add(name, (value / (full * now.part)) * 100, `${taka(value)} of the ${taka(full)} target, with ${Math.round(now.part * 100)}% of the month gone`, advice);
  };
  against("Orders against target", now.orderValue, now.target.orderValue, "Follow up the open quotations, largest first.");
  against("Profit against target", now.profit, now.target.profit, "Check the margin of this month's quotations and ask suppliers for better rates.");
  if (winRate !== null) add("Win rate", winRate, `${winRate}% of the inquiries decided in the last 3 months were won`, "See why inquiries are lost under Inquiry Results.");
  const live = d.fulfilment.confirmed + d.fulfilment.inProcurement + d.fulfilment.partiallyDelivered;
  if (live > 0) add("Deliveries on time", 100 - (d.fulfilment.lateDeliveries / live) * 100, `${d.fulfilment.lateDeliveries} of ${live} open orders are past the delivery date`, "Call the suppliers of the late orders and give the customers a new date.");
  if (d.finance) {
    const { receivables, overdueReceivables, payables } = d.finance;
    const cash = round2(d.finance.cash + d.finance.bank);
    if (receivables > 0) add("Customers pay on time", 100 - (overdueReceivables / receivables) * 100, `${taka(overdueReceivables)} of ${taka(receivables)} owed by customers is overdue`, "Collect the oldest invoices first; they are listed under Receivable Aging.");
    if (payables > 0) add("Cash to pay suppliers", (Math.max(0, cash) / payables) * 100, `${taka(cash)} in cash and bank against ${taka(payables)} owed to suppliers`, "Collect from customers before paying suppliers early, and agree payment dates.");
  }
  const score = metrics.length ? Math.round(metrics.reduce((t, m) => t + m.score, 0) / metrics.length) : null;
  return { score, level: score === null ? null : score >= 70 ? "GOOD" : score >= 45 ? "AVERAGE" : "BAD", metrics: metrics.sort((a, b) => a.score - b.score) };
}

/** Targets, what the last 6 months reached, and the condition of the business today. */
export async function targetReport(role: string) {
  const today = todayIso();
  const [y, m, day] = today.split("-").map(Number);
  const now = new Date(`${today}T00:00:00Z`);
  const [targets, d, quarter] = await Promise.all([readTargets(), dashboard({ from: iso(y, m, 1), to: now }, role), db().giftInquiry.findMany({ where: { date: { gte: iso(y, m - 2, 1), lte: now }, status: { in: ["WON", "LOST"] } }, select: { status: true } })]);
  const months = await Promise.all(
    Array.from({ length: 6 }, async (_, i) => {
      const [from, to] = [iso(y, m - i, 1), iso(y, m - i + 1, 0)];
      const key = from.toISOString().slice(0, 7);
      return { month: key, ...(await ordersOf(from, to)), target: targets.months[key] ?? targets.default, own: key in targets.months };
    }),
  );
  const won = quarter.filter((q) => q.status === "WON").length;
  const part = day / iso(y, m + 1, 0).getUTCDate();
  return { targets, months, condition: conditionOf(d, quarter.length ? Math.round((won / quarter.length) * 100) : null, { ...months[0], part }) };
}

/** Value before VAT and expected profit (as quoted) of the orders dated in a period. */
async function ordersOf(from: Date, to: Date) {
  const orders = await db().giftOrder.findMany({ where: { date: { gte: from, lte: to }, status: { not: "CANCELLED" } }, select: { discount: true, items: { select: { qty: true, unitPrice: true, estUnitCost: true } } } });
  const value = orders.map((o) => {
    const net = o.items.reduce((t, i) => t + Number(i.qty) * Number(i.unitPrice), 0) - Number(o.discount);
    return { net, profit: net - o.items.reduce((t, i) => t + Number(i.qty) * Number(i.estUnitCost), 0) };
  });
  return { orders: orders.length, orderValue: round2(value.reduce((t, v) => t + v.net, 0)), profit: round2(value.reduce((t, v) => t + v.profit, 0)) };
}
