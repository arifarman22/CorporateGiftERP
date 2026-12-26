import { createMoneyAccount, moneyAccountSchema, moneyBook } from "@/features/finance/money";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";
import { periodOf } from "@/lib/api/query";
import { businessOf } from "@/lib/business";

export const GET = apiHandler("finance:view", async (request) => ok(await moneyBook({ ...periodOf(new URL(request.url)), business: businessOf(request) })));
export const POST = apiHandler("finance:create", async (request, _c, actor) => ok(await createMoneyAccount(await parseJson(request, moneyAccountSchema), actor), 201));
