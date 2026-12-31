import type { Business } from "@/generated/prisma/client";
import { ACC } from "@/lib/accounting";
import { num, round2 } from "@/lib/money";
import { db, type Tx } from "@/lib/prisma/client";

/**
 * Profit or loss per sales order, read from the ledger, so all orders and the rows without an
 * order together are exactly the profit of the books.
 */

const monthOf = (date: Date) => date.toISOString().slice(0, 7);

/** The lines on income and expense accounts, summed per document, month and account. */
async function resultLines(client: Tx, filter: { to?: Date; business?: Business; companyId?: string | null }) {
  const lines = await client.journalLine.findMany({
    where: { business: filter.business, account: { type: { in: ["INCOME", "EXPENSE"] } }, entry: { companyId: filter.companyId, date: { lte: filter.to } } },
    select: { debit: true, credit: true, account: { select: { code: true, name: true, type: true } }, entry: { select: { date: true, companyId: true, sourceType: true, sourceId: true } } },
  });
  return lines.map((l) => ({
    account: l.account,
    companyId: l.entry.companyId,
    month: monthOf(l.entry.date),
    // A reversal belongs to the document it reverses.
    source: (l.entry.sourceType ?? "MANUAL").split(":")[0],
    sourceId: l.entry.sourceId ?? "",
    /** Positive raises the profit. */
    effect: num(l.credit) - num(l.debit),
  }));
}

/** Document id → order id, for every kind of document that touches the profit of an order. */
async function orderOfDocuments(client: Tx) {
  const pick = { select: { id: true, orderId: true } };
  const [deliveries, invoices, notes, costs, samples, orders] = await Promise.all([
    client.giftDelivery.findMany(pick),
    client.giftInvoice.findMany(pick),
    client.giftCreditNote.findMany(pick),
    client.giftOrderExpense.findMany(pick),
    client.giftSample.findMany({ select: { id: true, inquiryId: true } }),
    client.giftOrder.findMany({ select: { id: true, inquiryId: true, companyId: true } }),
  ]);
  const byInquiry = new Map(orders.flatMap((o) => (o.inquiryId ? [[o.inquiryId, o.id] as const] : [])));
  const map = new Map([...deliveries, ...invoices, ...notes, ...costs].map((d) => [d.id, d.orderId]));
  for (const s of samples) {
    const orderId = s.inquiryId && byInquiry.get(s.inquiryId);
    if (orderId) map.set(s.id, orderId);
  }
  return { orderOf: map, companyOf: new Map(orders.map((o) => [o.id, o.companyId])) };
}

export interface OverheadMonth {
  month: string;
  /** Office costs of the month. */
  cost: number;
  /** Net sales invoiced in the month. */
  sales: number;
  /** Office cost per 100 taka of sales; null when nothing was sold. */
  pct: number | null;
  /** Office cost that no order carries, because nothing was sold. */
  open: number;
}

/**
 * Rent, salary and bills belong to no single order. Every month's office cost is shared over the
 * orders invoiced in that month, by their net sales: the cost of one of our companies over its own
 * orders, a common cost over the orders of all of them.
 */
function shareOverhead(lines: Awaited<ReturnType<typeof resultLines>>, { orderOf, companyOf }: Awaited<ReturnType<typeof orderOfDocuments>>) {
  /** Month → company ("" = common) → cost. */
  const cost = new Map<string, Map<string, number>>();
  const sales = new Map<string, Map<string, number>>();
  for (const l of lines) {
    if (l.account.code === ACC.OFFICE) {
      const pools = cost.get(l.month) ?? new Map<string, number>();
      pools.set(l.companyId ?? "", (pools.get(l.companyId ?? "") ?? 0) - l.effect);
      cost.set(l.month, pools);
    }
    const orderId = l.account.type === "INCOME" && orderOf.get(l.sourceId);
    if (!orderId) continue;
    const month = sales.get(l.month) ?? new Map<string, number>();
    month.set(orderId, (month.get(orderId) ?? 0) + l.effect);
    sales.set(l.month, month);
  }
  const byOrder = new Map<string, number>();
  const months: OverheadMonth[] = [];
  for (const month of [...new Set([...cost.keys(), ...sales.keys()])].sort()) {
    // An order with more returns than sales in the month carries nothing.
    const sold = [...(sales.get(month) ?? [])].filter(([, net]) => net > 0.009).sort((a, b) => b[1] - a[1]);
    const net = round2(sold.reduce((t, [, v]) => t + v, 0));
    let total = 0;
    let open = 0;
    for (const [companyId, amount] of cost.get(month) ?? []) {
      const pool = round2(amount);
      total = round2(total + pool);
      const carriers = companyId ? sold.filter(([orderId]) => companyOf.get(orderId) === companyId) : sold;
      if (!pool) continue;
      if (!carriers.length) {
        open = round2(open + pool);
        continue;
      }
      const base = carriers.reduce((t, [, v]) => t + v, 0);
      let left = pool;
      // The largest order takes the rounding difference.
      for (const [orderId, value] of [...carriers].reverse()) {
        const share = orderId === carriers[0][0] ? round2(left) : round2((pool * value) / base);
        left = round2(left - share);
        byOrder.set(orderId, round2((byOrder.get(orderId) ?? 0) + share));
      }
    }
    months.push({ month, cost: total, sales: net, pct: net > 0 ? round2((total / net) * 100) : null, open });
  }
  return { byOrder, months };
}

/** Office cost carried by each order, and the months behind it. */
export async function overheadShares(client: Tx = db(), to?: Date) {
  const [lines, documents] = await Promise.all([resultLines(client, { to, business: "CORPORATE_GIFTS" }), orderOfDocuments(client)]);
  return shareOverhead(lines, documents);
}

const EMPTY = { sales: 0, goods: 0, direct: 0, sample: 0, other: 0 };
type Column = keyof typeof EMPTY;

function columnOf(account: { code: string; type: string }): Column {
  if (account.type === "INCOME") return "sales";
  if (account.code === ACC.COGS) return "goods";
  if (account.code === ACC.DIRECT_COSTS) return "direct";
  if (account.code === ACC.SAMPLE_COSTS) return "sample";
  return "other";
}

const WITHOUT_ORDER: Record<string, string> = {
  GIFT_SAMPLE: "Samples of inquiries without an order",
  STOCK_ADJUSTMENT: "Stock adjustments (loss, damage, count)",
  DEPRECIATION: "Depreciation of fixed assets",
  ASSET_DISPOSAL: "Fixed assets sold or scrapped",
  FIXED_ASSET: "Fixed assets",
  MANUAL: "Journal vouchers",
};

/**
 * Every order's profit or loss up to a date, plus what belongs to no order. `total` is the
 * "Profit / loss to date" of the balance sheet. With a company only its orders are shown; they still
 * carry their share of the common office cost, which is then put against the books in a row of its own.
 */
export async function orderResults(asOf: Date, business?: Business, companyId?: string | null) {
  const client = db();
  const [all, documents] = await Promise.all([resultLines(client, { to: asOf, business }), orderOfDocuments(client)]);
  const { orderOf } = documents;
  const { byOrder: overhead, months } = shareOverhead(all, documents);
  const lines = companyId === undefined ? all : all.filter((l) => l.companyId === companyId);
  const byOrder = new Map<string, typeof EMPTY>();
  const without = new Map<string, number>();
  for (const l of lines) {
    if (l.account.code === ACC.OFFICE) continue;
    const orderId = orderOf.get(l.sourceId);
    if (!orderId) {
      const label = WITHOUT_ORDER[l.source] ?? "Other";
      without.set(label, (without.get(label) ?? 0) + l.effect);
      continue;
    }
    const row = byOrder.get(orderId) ?? { ...EMPTY };
    const column = columnOf(l.account);
    row[column] += column === "sales" ? l.effect : -l.effect;
    byOrder.set(orderId, row);
  }
  const orders = await client.giftOrder.findMany({
    where: { id: { in: [...byOrder.keys()] } },
    orderBy: [{ date: "desc" }, { no: "desc" }],
    select: { id: true, no: true, date: true, status: true, customerPoNo: true, customer: { select: { id: true, name: true } }, purchaseOrders: { where: { status: { not: "CANCELLED" } }, orderBy: { no: "asc" }, select: { id: true, no: true } } },
  });
  const rows = orders.map((order) => {
    const r = byOrder.get(order.id)!;
    const profit = round2(r.sales - r.goods - r.direct - r.sample - r.other);
    const share = companyId && documents.companyOf.get(order.id) !== companyId ? 0 : (overhead.get(order.id) ?? 0);
    const [sales, goods, direct, sample, other] = [r.sales, r.goods, r.direct, r.sample, r.other].map(round2);
    return { ...order, sales, goods, direct, sample, other, profit, overhead: share, net: round2(profit - share) };
  });
  const ordersNet = round2(rows.reduce((t, r) => t + r.net, 0));
  if (companyId === undefined) {
    const openOverhead = round2(months.reduce((t, m) => t + m.open, 0));
    if (openOverhead) without.set("Office cost of months without sales", -openOverhead);
  } else {
    const books = lines.reduce((t, l) => t + l.effect, 0);
    const shown = ordersNet + [...without.values()].reduce((t, v) => t + v, 0);
    without.set(companyId === null ? "Common office cost, shared over the orders of all companies" : "Office cost: common part carried by these orders, less own cost of months without sales", books - shown);
  }
  const unallocated = [...without].map(([label, amount]) => ({ label, amount: round2(amount) })).filter((r) => r.amount);
  return { rows, unallocated, months: months.filter((m) => m.cost), ordersNet, total: round2(ordersNet + unallocated.reduce((t, r) => t + r.amount, 0)) };
}
