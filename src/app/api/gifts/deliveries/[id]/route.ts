import { getDelivery } from "@/features/gifts/server/orders";
import { apiHandler, ok, parseId } from "@/lib/api/handler";
import { forOrderViewer } from "@/lib/redact";

type Ctx = { params: Promise<{ id: string }> };

export const GET = apiHandler("gifts:view", async (_r, { params }: Ctx, actor) => ok(forOrderViewer(await getDelivery(parseId((await params).id, "Delivery")), actor)));
