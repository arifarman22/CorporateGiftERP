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
