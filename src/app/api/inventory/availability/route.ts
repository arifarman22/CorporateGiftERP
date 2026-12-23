import { availability } from "@/features/inventory/server";
import { badRequest } from "@/lib/api/errors";
import { apiHandler, ok, parseId } from "@/lib/api/handler";

export const GET = apiHandler("authenticated", async (request) => {
  const url = new URL(request.url);
  const productId = url.searchParams.get("productId");
  const warehouseId = url.searchParams.get("warehouseId");
  if (!productId || !warehouseId) throw badRequest("productId and warehouseId are required.");
  return ok(await availability(parseId(productId, "Product"), parseId(warehouseId, "Warehouse")));
});
