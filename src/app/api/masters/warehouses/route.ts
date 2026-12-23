import { createWarehouse, listWarehouses, warehouseSchema } from "@/features/masters/server";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

export const GET = apiHandler("authenticated", async () => ok(await listWarehouses()));
export const POST = apiHandler("inventory:create", async (request) => ok(await createWarehouse(await parseJson(request, warehouseSchema)), 201));
