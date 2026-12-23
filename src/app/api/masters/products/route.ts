import { createProduct, listProducts, productSchema } from "@/features/masters/server";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

export const GET = apiHandler("masters:view", async () => ok(await listProducts()));
export const POST = apiHandler("masters:create", async (request) => ok(await createProduct(await parseJson(request, productSchema)), 201));
