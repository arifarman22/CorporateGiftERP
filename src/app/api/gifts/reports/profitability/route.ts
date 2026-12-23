import { listOrders } from "@/features/gifts/server/orders";
import { apiHandler, ok } from "@/lib/api/handler";
import { periodOf } from "@/lib/api/query";

/** Orders dated in ?from&to with estimated vs actual profit (profit:view). */
export const GET = apiHandler("profit:view", async (request) => {
  const { from, to } = periodOf(new URL(request.url));
  const orders = await listOrders();
  return ok(orders.filter((o) => o.date >= from && o.date <= to));
});
