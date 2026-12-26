import { createWarehouse, listWarehouses, warehouseSchema } from "@/features/masters/server";
import { AppError } from "@/lib/api/errors";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";
import { can } from "@/lib/permissions";

export const GET = apiHandler("authenticated", async () => ok(await listWarehouses()));
/** Purchasing also adds warehouses, on the spot while buying or receiving. */
export const POST = apiHandler("authenticated", async (request, _c, actor) => {
  if (!can(actor.role, "inventory:create") && !can(actor.role, "purchase:create")) throw new AppError(403, "FORBIDDEN", "You may not add warehouses.");
  return ok(await createWarehouse(await parseJson(request, warehouseSchema)), 201);
});
