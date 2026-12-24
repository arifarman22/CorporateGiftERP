import { listReminders } from "@/features/gifts/server/reminders";
import { apiHandler, ok } from "@/lib/api/handler";

/** GET ?days=&customerId=&ownerId= — follow-ups, deliveries, bills and payments due within `days`, and everything missed. */
export const GET = apiHandler("gifts:view", async (request) => {
  const params = new URL(request.url).searchParams;
  const days = Math.min(365, Math.max(0, Math.trunc(Number(params.get("days") ?? 7)) || 0));
  return ok(await listReminders({ days, customerId: params.get("customerId") || undefined, ownerId: params.get("ownerId") || undefined }));
});
