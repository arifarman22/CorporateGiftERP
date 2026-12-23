import { getPurchaseOrder } from "@/features/purchase/server";
import { apiHandler, ok, parseId } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

export const GET = apiHandler("purchase:view", async (_r, { params }: Ctx) => ok(await getPurchaseOrder(parseId((await params).id, "Purchase order"))));
