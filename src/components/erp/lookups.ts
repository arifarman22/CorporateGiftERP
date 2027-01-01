"use client";

import { useEffect } from "react";
import type { SupplierType } from "@/lib/supplier-type";
import { money, useApi } from "./kit";

export interface Lookups {
  customers: { id: string; code: string; name: string; creditDays: number; deliveryAddress: string | null; contactPerson: string | null }[];
  suppliers: { id: string; code: string; name: string; type: SupplierType }[];
  products: { id: string; sku: string; name: string; unit: string; category: string | null; standardCost: number; sellingPrice: number }[];
  warehouses: { id: string; code: string; name: string }[];
  users: { id: string; name: string }[];
  /** Our own companies, the main one first. */
  companies: { id: string; code: string; name: string }[];
  /** Cash, bank and mobile accounts. */
  moneyAccounts: { id: string; code: string; name: string; accountNo: string | null; /** null: the user may not see it. */ balance: number | null; allowOverdraft: boolean }[];
}

const CHANGED = "lookups-changed";
/** Something was added while a form is open: every open picker loads its list again. */
export const refreshLookups = () => window.dispatchEvent(new Event(CHANGED));

/** Customers, suppliers, products, warehouses, users and money accounts for pickers. */
export function useLookups() {
  const { data, reload } = useApi<Lookups>("/api/lookups", { live: false });
  useEffect(() => {
    window.addEventListener(CHANGED, reload);
    return () => window.removeEventListener(CHANGED, reload);
  }, [reload]);
  return data;
}

/** "City Bank (1234) · 3,70,000.00" */
export const accountLabel = (a: Lookups["moneyAccounts"][number]) => `${a.name}${a.accountNo ? ` (${a.accountNo})` : ""}${a.balance === null ? "" : ` · ${money(a.balance)}`}`;

/** The usual account of a payment method: cash 1110, mobile banking 1130, else the bank. With several banks the user has to choose. */
export const usualAccount = (lookups: Lookups | undefined, method: string) => {
  const accounts = lookups?.moneyAccounts ?? [];
  const own = method === "CASH" ? "1110" : method === "MOBILE_BANKING" ? "1130" : null;
  const fitting = own ? accounts.filter((a) => a.code === own) : accounts.filter((a) => a.code !== "1110" && a.code !== "1130");
  return fitting.length === 1 ? fitting[0].id : "";
};

export const options = (rows: readonly { id: string; name: string; code?: string; sku?: string }[] | undefined) =>
  (rows ?? []).map((r) => ({ value: r.id, label: r.code || r.sku ? `${r.name} (${r.code ?? r.sku})` : r.name }));

export const PAYMENT_METHODS = [
  { value: "BANK", label: "Bank transfer" },
  { value: "CASH", label: "Cash" },
  { value: "MOBILE_BANKING", label: "Mobile banking" },
  { value: "CHEQUE", label: "Cheque" },
];
