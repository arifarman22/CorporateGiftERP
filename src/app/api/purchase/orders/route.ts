import { createPurchaseOrder, listPurchaseOrders, poSchema } from "@/features/purchase/server";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";
import { businessOf } from "@/lib/business";

export const GET = apiHandler("purchase:view", async (request) => ok(await listPurchaseOrders(businessOf(request))));
export const POST = apiHandler("purchase:create", async (request, _c, actor) => ok(await createPurchaseOrder(await parseJson(request, poSchema), actor), 201));
