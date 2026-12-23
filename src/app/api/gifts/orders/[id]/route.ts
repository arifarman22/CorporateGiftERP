import { getOrder, orderUpdateSchema, updateOrder } from "@/features/gifts/server/orders";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";
import { forOrderViewer } from "@/lib/redact";

type Ctx = { params: Promise<{ id: string }> };

export const GET = apiHandler("gifts:view", async (_r, { params }: Ctx, actor) => ok(forOrderViewer(await getOrder(parseId((await params).id, "Order")), actor)));
/** Authorized amendment of order details (customer PO, delivery date and address, terms). */
export const PUT = apiHandler("gifts:edit", async (request, { params }: Ctx) => ok(await updateOrder(parseId((await params).id, "Order"), await parseJson(request, orderUpdateSchema))));
