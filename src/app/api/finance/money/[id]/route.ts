import { moneyAccountUpdateSchema, updateMoneyAccount } from "@/features/finance/money";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";

export const PUT = apiHandler("finance:edit", async (request, { params }: { params: Promise<{ id: string }> }) => ok(await updateMoneyAccount(parseId((await params).id, "Account"), await parseJson(request, moneyAccountUpdateSchema))));
