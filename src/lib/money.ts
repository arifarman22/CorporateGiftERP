/** Prisma Decimal / string / number → number (null and undefined → 0). */
export function num(value: unknown): number {
  if (value === null || value === undefined || value === "") return 0;
  const n = typeof value === "number" ? value : Number(String(value));
  return Number.isFinite(n) ? n : 0;
}

/** Rounds to 2 decimals (money), avoiding 1.005 → 1.00 float errors. */
export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function round4(value: number): number {
  return Math.round((value + Number.EPSILON) * 10_000) / 10_000;
}

export function sum<T>(rows: readonly T[], pick: (row: T) => number): number {
  return rows.reduce((total, row) => total + pick(row), 0);
}

/** Selling price per unit for a cost and a margin on the selling price (gross margin %). */
export function priceForMargin(unitCost: number, marginPct: number): number {
  if (marginPct >= 100) return round2(unitCost * 2);
  return round2(unitCost / (1 - marginPct / 100));
}

/** Selling price per unit for a markup on cost: cost × (1 + markup). */
export function priceForMarkup(unitCost: number, markupPct: number): number {
  return round2(unitCost * (1 + markupPct / 100));
}

/** Markup % of a selling price over its cost: (price − cost) / cost. */
export function markupOf(unitPrice: number, unitCost: number): number {
  if (unitCost <= 0) return 0;
  return round2(((unitPrice - unitCost) / unitCost) * 100);
}

/** Gross margin % of a selling price over a cost: (price − cost) / price. */
export function marginOf(unitPrice: number, unitCost: number): number {
  if (unitPrice <= 0) return 0;
  return round2(((unitPrice - unitCost) / unitPrice) * 100);
}

/**
 * Lines whose gross margin is under the minimum once the quotation discount is shared over
 * the lines by value. Used by the approval check and the quotation screen.
 */
export function lowMarginCount(items: readonly { qty: unknown; unitPrice: unknown; unitCost: unknown }[], discount: unknown, minMarginPct: number): number {
  const subtotal = sum(items, (i) => num(i.qty) * num(i.unitPrice));
  const factor = subtotal > 0 ? 1 - num(discount) / subtotal : 1;
  return items.filter((i) => {
    const price = num(i.unitPrice) * factor;
    return price <= 0 ? num(i.unitCost) > 0 : marginOf(price, num(i.unitCost)) < minMarginPct;
  }).length;
}

/** Agreed order discount not yet given on an invoice. Anything above it needs approval. */
export function discountLeft(orderDiscount: number, alreadyGiven: number): number {
  return Math.max(0, round2(orderDiscount - alreadyGiven));
}

/**
 * The part of an order's agreed discount that belongs on an invoice: by value on partial
 * invoices, and whatever is left on the invoice that completes the billing.
 */
export function invoiceDiscount(input: { orderDiscount: number; orderSubtotal: number; alreadyGiven: number; amount: number; completes: boolean }): number {
  const left = discountLeft(input.orderDiscount, input.alreadyGiven);
  const share = input.orderSubtotal > 0 ? round2((input.orderDiscount * input.amount) / input.orderSubtotal) : 0;
  return Math.min(input.completes ? left : Math.min(left, share), round2(input.amount));
}

const BDT = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const QTY = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 });

/** 1,23,456.00 (Bangladeshi grouping). */
export function formatMoney(value: unknown): string {
  return BDT.format(num(value));
}

export function formatQty(value: unknown): string {
  return QTY.format(num(value));
}

export function formatPct(value: unknown): string {
  return `${num(value).toFixed(1)}%`;
}
