import { listDeliveries } from "@/features/gifts/server/orders";
import { apiHandler, ok } from "@/lib/api/handler";

export const GET = apiHandler("gifts:view", async () => ok(await listDeliveries()));
