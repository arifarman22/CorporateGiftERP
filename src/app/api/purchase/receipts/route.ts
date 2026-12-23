import { listGoodsReceipts } from "@/features/purchase/server";
import { apiHandler, ok } from "@/lib/api/handler";

export const GET = apiHandler("purchase:view", async () => ok(await listGoodsReceipts()));
