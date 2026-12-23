import { addSupplierPrice, supplierPriceSchema } from "@/features/masters/server";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

/** Adds a supplier price to the product's history (earlier prices are kept). */
export const POST = apiHandler("purchase:create", async (request, { params }: Ctx) => ok(await addSupplierPrice(parseId((await params).id, "Product"), await parseJson(request, supplierPriceSchema)), 201));
