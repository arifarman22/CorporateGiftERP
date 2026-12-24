import { accountSchema, createAccount, listAccounts } from "@/features/finance/server";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";
import { businessOf } from "@/lib/business";

export const GET = apiHandler("finance:view", async (request) => ok(await listAccounts(businessOf(request))));
export const POST = apiHandler("finance:approve", async (request) => ok(await createAccount(await parseJson(request, accountSchema)), 201));
