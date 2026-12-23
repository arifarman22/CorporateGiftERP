import { stockMoves } from "@/features/inventory/server";
import { apiHandler, ok } from "@/lib/api/handler";
import { periodOf } from "@/lib/api/query";

export const GET = apiHandler("inventory:view", async (request) => {
  const url = new URL(request.url);
  return ok(await stockMoves({ ...periodOf(url), productId: url.searchParams.get("productId") || undefined, warehouseId: url.searchParams.get("warehouseId") || undefined }));
});
