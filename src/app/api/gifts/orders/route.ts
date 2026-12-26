import { createDirectOrder, directOrderSchema, listOrders } from "@/features/gifts/server/orders";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";
import { forOrderViewer } from "@/lib/redact";

export const GET = apiHandler("gifts:view", async (_r, _c, actor) => ok(forOrderViewer(await listOrders(), actor)));
/** A direct order, without inquiry and quotation. */
export const POST = apiHandler("gifts:create", async (request, _c, actor) => ok(await createDirectOrder(await parseJson(request, directOrderSchema), actor), 201));
