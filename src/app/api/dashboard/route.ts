import { dashboard } from "@/features/dashboard/server";
import { apiHandler, ok } from "@/lib/api/handler";
import { dateParam, periodOf } from "@/lib/api/query";

/** GET /api/dashboard?from=YYYY-MM-DD&to=YYYY-MM-DD&customerId=&ownerId=&trendTo= */
export const GET = apiHandler("authenticated", async (request, _ctx, actor) => {
  const url = new URL(request.url);
  const { from, to } = periodOf(url);
  return ok(await dashboard({ from, to, trendTo: dateParam(url, "trendTo"), customerId: url.searchParams.get("customerId") || undefined, ownerId: url.searchParams.get("ownerId") || undefined }, actor.role));
});
