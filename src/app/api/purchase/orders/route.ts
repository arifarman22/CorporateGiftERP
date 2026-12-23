import { createPurchaseOrder, listPurchaseOrders, poSchema } from "@/features/purchase/server";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

export const GET = apiHandler("purchase:view", async () => ok(await listPurchaseOrders()));
export const POST = apiHandler("purchase:create", async (request, _c, actor) => ok(await createPurchaseOrder(await parseJson(request, poSchema), actor), 201));
