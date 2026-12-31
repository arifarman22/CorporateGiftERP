import { depreciationSchema, runDepreciation } from "@/features/finance/assets";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

export const POST = apiHandler("finance:create", async (request, _c, actor) => ok(await runDepreciation(await parseJson(request, depreciationSchema), actor), 201));
