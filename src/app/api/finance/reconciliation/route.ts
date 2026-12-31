import { openLines, reconciliationSchema, saveReconciliation } from "@/features/finance/reconciliation";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";
import { periodOf } from "@/lib/api/query";

/** GET ?accountId=&to= : lines that are on no bank statement yet. */
export const GET = apiHandler("finance:view", async (request) => {
  const url = new URL(request.url);
  return ok(await openLines(parseId(url.searchParams.get("accountId") ?? "", "Account"), periodOf(url).to));
});
export const POST = apiHandler("finance:create", async (request, _c, actor) => ok(await saveReconciliation(await parseJson(request, reconciliationSchema), actor), 201));
