import { adjustmentSchema, createAdjustment, listAdjustments } from "@/features/inventory/server";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

export const GET = apiHandler("inventory:view", async () => ok(await listAdjustments()));
/** Stock adjustments and transfers need the inventory approval right. */
export const POST = apiHandler("inventory:approve", async (request, _c, actor) => ok(await createAdjustment(await parseJson(request, adjustmentSchema), actor), 201));
