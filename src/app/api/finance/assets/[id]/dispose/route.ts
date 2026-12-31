import { disposalSchema, disposeAsset } from "@/features/finance/assets";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

export const POST = apiHandler("finance:approve", async (request, { params }: Ctx, actor) => ok(await disposeAsset(parseId((await params).id, "Asset"), await parseJson(request, disposalSchema), actor)));
