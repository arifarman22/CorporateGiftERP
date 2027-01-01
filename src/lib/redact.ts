import type { Actor } from "@/lib/auth/actor";
import { can } from "@/lib/permissions";

/**
 * Fields that reveal what the company paid or earns. Sales users quote from the cost sheet,
 * so inquiry costing and quotation margins stay visible to Corporate Gifts users; what an
 * order actually cost and earned is for roles holding `profit:view` only.
 */
const ORDER_COST_KEYS = new Set(["profit", "estUnitCost", "estSampleCost", "sourcing", "importPlan", "expenses", "purchaseOrders", "closeChecks", "unitCost", "goodsCost", "freeCost", "receivedValue"]);

function strip(value: unknown, keys: Set<string>): unknown {
  if (Array.isArray(value)) return value.map((v) => strip(v, keys));
  // Only plain records: a Decimal or Date is a value and must reach the response as it is.
  if (value && typeof value === "object" && [Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    return Object.fromEntries(Object.entries(value).filter(([k]) => !keys.has(k)).map(([k, v]) => [k, strip(v, keys)]));
  }
  return value;
}

/** Order data as the actor may see it. */
export function forOrderViewer<T>(data: T, actor: Actor): T {
  return can(actor.role, "profit:view") ? data : (strip(data, ORDER_COST_KEYS) as T);
}
