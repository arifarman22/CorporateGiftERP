import { inquiryReport } from "@/features/gifts/server/inquiry-report";
import { apiHandler, ok } from "@/lib/api/handler";
import { periodOf } from "@/lib/api/query";

/** GET ?from=&to=&customerId=&ownerId= — results per employee and customer, and why inquiries were lost. */
export const GET = apiHandler("gifts:view", async (request) => {
  const url = new URL(request.url);
  return ok(await inquiryReport({ ...periodOf(url), customerId: url.searchParams.get("customerId") || undefined, ownerId: url.searchParams.get("ownerId") || undefined }));
});
