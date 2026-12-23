import { createSupplier, listSuppliers, supplierSchema } from "@/features/masters/server";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

export const GET = apiHandler("masters:view", async () => ok(await listSuppliers()));
export const POST = apiHandler("masters:create", async (request) => ok(await createSupplier(await parseJson(request, supplierSchema)), 201));
