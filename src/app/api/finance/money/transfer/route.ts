import { transferMoney, transferSchema } from "@/features/finance/money";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

export const POST = apiHandler("finance:create", async (request, _c, actor) => ok(await transferMoney(await parseJson(request, transferSchema), actor), 201));
