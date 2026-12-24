import { customerPricingHistory } from "@/features/masters/server";
import { apiHandler, ok, parseId } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

export const GET = apiHandler("profit:view", async (_r, { params }: Ctx) => ok(await customerPricingHistory(parseId((await params).id, "Product"))));
