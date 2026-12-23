import { listGoodsReceipts } from "@/features/purchase/server";
import { apiHandler, ok } from "@/lib/api/handler";
import { businessOf } from "@/lib/business";

export const GET = apiHandler("purchase:view", async (request) => ok(await listGoodsReceipts(businessOf(request))));
