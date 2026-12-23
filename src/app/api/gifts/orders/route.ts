import { listOrders } from "@/features/gifts/server/orders";
import { apiHandler, ok } from "@/lib/api/handler";
import { forOrderViewer } from "@/lib/redact";

export const GET = apiHandler("gifts:view", async (_r, _c, actor) => ok(forOrderViewer(await listOrders(), actor)));
