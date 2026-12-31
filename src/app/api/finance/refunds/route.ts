import { createRefund, listRefunds, refundSchema } from "@/features/finance/server";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

export const GET = apiHandler("finance:view", async () => ok(await listRefunds()));
/** Money given back is a manager's decision, like a credit note. */
export const POST = apiHandler("finance:approve", async (request, _c, actor) => ok(await createRefund(await parseJson(request, refundSchema), actor), 201));
