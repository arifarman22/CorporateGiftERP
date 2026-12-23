import { accountSchema, createAccount, listAccounts } from "@/features/finance/server";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

export const GET = apiHandler("finance:view", async () => ok(await listAccounts()));
export const POST = apiHandler("finance:approve", async (request) => ok(await createAccount(await parseJson(request, accountSchema)), 201));
