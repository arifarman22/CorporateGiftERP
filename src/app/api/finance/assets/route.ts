import { assetSchema, createAsset, listAssets } from "@/features/finance/assets";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

export const GET = apiHandler("finance:view", async () => ok(await listAssets()));
export const POST = apiHandler("finance:create", async (request, _c, actor) => ok(await createAsset(await parseJson(request, assetSchema), actor), 201));
