import { cancelRefund } from "@/features/finance/server";
import { reasonSchema } from "@/features/gifts/server/orders";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

export const POST = apiHandler("finance:approve", async (request, { params }: Ctx, actor) => ok(await cancelRefund(parseId((await params).id, "Refund"), (await parseJson(request, reasonSchema)).reason, actor)));
