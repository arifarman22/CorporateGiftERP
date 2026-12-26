import { customerReport } from "@/features/gifts/server/customer-report";
import { badRequest } from "@/lib/api/errors";
import { apiHandler, ok, parseId } from "@/lib/api/handler";

/** GET ?customerId= — everything about one customer. */
export const GET = apiHandler("gifts:view", async (request, _c, actor) => {
  const id = new URL(request.url).searchParams.get("customerId");
  if (!id) throw badRequest("Choose a customer.");
  return ok(await customerReport(parseId(id, "Customer"), actor));
});
