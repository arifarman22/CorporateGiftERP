import { getProduct, updateProduct, productSchema } from "@/features/masters/server";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

export const GET = apiHandler("masters:view", async (_r, { params }: Ctx) => ok(await getProduct(parseId((await params).id, "Product"))));
export const PUT = apiHandler("masters:edit", async (request, { params }: Ctx) => ok(await updateProduct(parseId((await params).id, "Product"), await parseJson(request, productSchema))));
