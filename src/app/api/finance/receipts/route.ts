import { createReceipt, listReceipts, receiptSchema } from "@/features/finance/server";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

export const GET = apiHandler("finance:view", async () => ok(await listReceipts()));
export const POST = apiHandler("finance:create", async (request, _c, actor) => ok(await createReceipt(await parseJson(request, receiptSchema), actor), 201));
