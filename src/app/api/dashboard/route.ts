import { dashboard } from "@/features/dashboard/server";
import { apiHandler, ok } from "@/lib/api/handler";
import { periodOf } from "@/lib/api/query";

/** GET /api/dashboard?from=YYYY-MM-DD&to=YYYY-MM-DD&customerId=&ownerId= */
export const GET = apiHandler("authenticated", async (request, _ctx, actor) => {
  const url = new URL(request.url);
  const { from, to } = periodOf(url);
  return ok(await dashboard({ from, to, customerId: url.searchParams.get("customerId") || undefined, ownerId: url.searchParams.get("ownerId") || undefined }, actor.role));
});
