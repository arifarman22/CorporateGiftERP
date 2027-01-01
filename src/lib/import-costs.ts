import { num, round4 } from "@/lib/money";

/**
 * Costs on top of the supplier's price, on a supplier offer: first those of bringing imported goods in,
 * then those with `local`, which every supplier's offer can have. Freight is typed in USD, the rest in
 * BDT. They raise the price per piece that is compared and quoted. They are paid to others than the
 * supplier, so the purchase order keeps the supplier's own price and each cost is recorded on the
 * order (as `expense`) when it is paid.
 */
export const IMPORT_COSTS = [
  { id: "freight", label: "Freight (sea / air)", basis: "UNIT", expense: "FREIGHT" },
  { id: "insurance", label: "Insurance", basis: "TOTAL", expense: "Insurance" },
  { id: "duty", label: "Customs duty", basis: "PERCENT", expense: "CUSTOMS" },
  { id: "vat", label: "VAT at import (not recoverable)", basis: "PERCENT", expense: "VAT" },
  { id: "tax", label: "Advance tax (AIT / AT)", basis: "PERCENT", expense: "Advance tax at import" },
  { id: "clearing", label: "C&F agent and port charges", basis: "TOTAL", expense: "C&F and port charges" },
  { id: "bank", label: "LC and bank charges", basis: "TOTAL", expense: "LC and bank charges" },
  { id: "other", label: "Other import cost", basis: "TOTAL", expense: "Other import cost" },
  { id: "printing", label: "Printing", basis: "TOTAL", expense: "PRINTING", local: true },
  { id: "branding", label: "Branding", basis: "TOTAL", expense: "BRANDING", local: true },
  { id: "packaging", label: "Packaging", basis: "TOTAL", expense: "PACKAGING", local: true },
  { id: "transport", label: "Transport to our warehouse", basis: "TOTAL", expense: "TRANSPORT", local: true },
] as const;

export type ImportCostId = (typeof IMPORT_COSTS)[number]["id"];
/** The costs an offer of this kind of supplier can have. */
export const costsFor = (imported: boolean) => IMPORT_COSTS.filter((c) => imported || "local" in c);
export const isLocalCost = (id: ImportCostId) => IMPORT_COSTS.some((c) => c.id === id && "local" in c);
export const IMPORT_BASES = ["TOTAL", "UNIT", "PERCENT"] as const;
export type ImportBasis = (typeof IMPORT_BASES)[number];

export interface ImportCosts {
  /** Pieces the "total" amounts are for. */
  qty: number;
  /** `usdRate`: the value is in USD, at this many BDT for one (freight; older offers have it in BDT). */
  lines: { id: ImportCostId; value: number; basis: ImportBasis; usdRate?: number }[];
}

export interface ImportCostLine {
  id: ImportCostId;
  label: string;
  expense: string;
  /** BDT for one piece. */
  perUnit: number;
}

/**
 * What every cost adds to one piece at `price` (BDT, as paid to the supplier). Percentages follow
 * customs: freight, insurance and the local costs on the goods; duty and advance tax on goods + freight + insurance;
 * VAT on all that plus the duty.
 */
export function importCostLines(costs: ImportCosts | null | undefined, price: number): ImportCostLine[] {
  if (!costs) return [];
  const qty = num(costs.qty);
  const per = (id: ImportCostId, base: number) => {
    const line = costs.lines.find((l) => l.id === id);
    if (!line) return 0;
    const value = num(line.value) * (line.usdRate === undefined || line.basis === "PERCENT" ? 1 : num(line.usdRate));
    return line.basis === "UNIT" ? value : line.basis === "PERCENT" ? (base * value) / 100 : qty > 0 ? value / qty : 0;
  };
  const landed = price + per("freight", price) + per("insurance", price);
  const withDuty = landed + per("duty", landed);
  const baseOf = (id: ImportCostId) => (id === "duty" || id === "tax" ? landed : id === "vat" ? withDuty : price);
  return IMPORT_COSTS.map(({ id, label, expense }) => ({ id, label, expense, perUnit: round4(per(id, baseOf(id))) })).filter((l) => l.perUnit > 0);
}

/** All costs of one piece on top of the supplier's price, BDT. */
export const importCostOf = (costs: ImportCosts | null | undefined, price: number) => round4(importCostLines(costs, price).reduce((t, l) => t + l.perUnit, 0));

interface OfferPrice {
  unitPrice: unknown;
  exchangeRate: unknown;
  importCost?: unknown;
}
/** BDT per piece that the supplier gets. */
export const supplierPrice = (o: OfferPrice) => round4(num(o.unitPrice) * num(o.exchangeRate));
/** BDT per piece in our warehouse: the supplier's price and the costs on top. */
export const landedPrice = (o: OfferPrice) => round4(supplierPrice(o) + num(o.importCost));
