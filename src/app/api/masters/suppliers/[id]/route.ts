import { getSupplier, supplierUpdateSchema, updateSupplier } from "@/features/masters/server";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

export const GET = apiHandler("masters:view", async (_r, { params }: Ctx) => ok(await getSupplier(parseId((await params).id, "Supplier"))));
export const PUT = apiHandler("masters:edit", async (request, { params }: Ctx) => ok(await updateSupplier(parseId((await params).id, "Supplier"), await parseJson(request, supplierUpdateSchema))));
