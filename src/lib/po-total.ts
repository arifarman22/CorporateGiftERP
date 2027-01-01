import { num, round2, round4 } from "@/lib/money";

export interface PoAmounts {
  items: { qty: unknown; unitCost: unknown }[];
  vatPct?: unknown;
  discount?: unknown;
  transportCharge?: unknown;
}

/** The sums at the bottom of a purchase order: goods, VAT, less discount, plus transport. */
export function poTotals(po: PoAmounts) {
  const net = round2(po.items.reduce((t, i) => t + num(i.qty) * num(i.unitCost), 0));
  const vat = round2((net * num(po.vatPct)) / 100);
  const grand = round2(net + vat - num(po.discount) + num(po.transportCharge));
  return { net, vat, withVat: round2(net + vat), grand };
}

/** What one piece really costs: VAT, discount and transport are shared over the goods by value. */
export function landedFactor(po: PoAmounts) {
  const { net, grand } = poTotals(po);
  return net > 0 ? grand / net : 1;
}
export const landedUnitCost = (po: PoAmounts, unitCost: unknown) => round4(num(unitCost) * landedFactor(po));
