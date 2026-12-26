import { moneyBalances } from "@/features/finance/money";
import { lookups } from "@/features/masters/server";
import { apiHandler, ok } from "@/lib/api/handler";
import { businessOf } from "@/lib/business";
import { can } from "@/lib/permissions";

/** Active customers, suppliers, products, warehouses, users and money accounts for pickers. Balances only for those who may see the accounts. */
export const GET = apiHandler("authenticated", async (request, _c, actor) => {
  const [lists, balances] = await Promise.all([lookups(), can(actor.role, "finance:view") ? moneyBalances(businessOf(request)) : null]);
  return ok({ ...lists, moneyAccounts: lists.moneyAccounts.map((a) => ({ ...a, balance: balances ? (balances.get(a.id) ?? 0) : null })) });
});
