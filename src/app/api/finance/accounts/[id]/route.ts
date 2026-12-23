import { accountSchema, updateAccount } from "@/features/finance/server";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

export const PUT = apiHandler("finance:approve", async (request, { params }: Ctx) => ok(await updateAccount(parseId((await params).id, "Account"), await parseJson(request, accountSchema))));
