import { listNotifications } from "@/features/notifications/server";
import { apiHandler, ok } from "@/lib/api/handler";

/** GET /api/notifications?limit= — the signed-in person's own notifications, newest first. */
export const GET = apiHandler("authenticated", async (request, _c, actor) => {
  const limit = Number(new URL(request.url).searchParams.get("limit"));
  return ok(await listNotifications(actor, Number.isInteger(limit) && limit > 0 ? Math.min(limit, 200) : 15));
});
