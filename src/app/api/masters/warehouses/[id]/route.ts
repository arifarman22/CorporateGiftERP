import { updateWarehouse, warehouseSchema } from "@/features/masters/server";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

export const PUT = apiHandler("inventory:edit", async (request, { params }: Ctx) => ok(await updateWarehouse(parseId((await params).id, "Warehouse"), await parseJson(request, warehouseSchema))));
