"use client";

import { useApi } from "./kit";

export interface Lookups {
  customers: { id: string; code: string; name: string; creditDays: number; deliveryAddress: string | null; contactPerson: string | null }[];
  suppliers: { id: string; code: string; name: string }[];
  products: { id: string; sku: string; name: string; unit: string; standardCost: number; sellingPrice: number }[];
  warehouses: { id: string; code: string; name: string }[];
  users: { id: string; name: string }[];
}

/** Customers, suppliers, products, warehouses and users for pickers. */
export function useLookups() {
  return useApi<Lookups>("/api/lookups", { live: false }).data;
}

export const options = <T extends { id: string; name: string; code?: string; sku?: string }>(rows: readonly T[] | undefined) =>
  (rows ?? []).map((r) => ({ value: r.id, label: r.code || r.sku ? `${r.name} (${r.code ?? r.sku})` : r.name }));

export const PAYMENT_METHODS = [
  { value: "BANK", label: "Bank transfer" },
  { value: "CASH", label: "Cash" },
  { value: "MOBILE_BANKING", label: "Mobile banking" },
  { value: "CHEQUE", label: "Cheque" },
];
