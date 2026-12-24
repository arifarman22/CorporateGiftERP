import { dailyReport } from "@/features/gifts/server/inquiry-report";
import { apiHandler, ok } from "@/lib/api/handler";
import { dateParam } from "@/lib/api/query";
import { toDateInput, todayIso } from "@/lib/validation";

/** GET ?day=&ownerId= — inquiries received and quotations sent on one day (default: today). */
export const GET = apiHandler("gifts:view", async (request) => {
  const url = new URL(request.url);
  return ok(await dailyReport(toDateInput(dateParam(url, "day")) || todayIso(), url.searchParams.get("ownerId") || undefined));
});
