import { itemReport } from "@/features/gifts/server/item-report";
import { apiHandler, ok } from "@/lib/api/handler";
import { periodOf } from "@/lib/api/query";

/** GET ?from=&to=&customerId=&ownerId= — best items by profit and lost items with reasons. */
export const GET = apiHandler("profit:view", async (request) => {
  const url = new URL(request.url);
  return ok(await itemReport({ ...periodOf(url), customerId: url.searchParams.get("customerId") || undefined, ownerId: url.searchParams.get("ownerId") || undefined }));
});
