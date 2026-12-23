import { applyAdvance, applyAdvanceSchema } from "@/features/finance/server";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

/** Applies an unapplied receipt (customer advance) to an invoice. */
export const POST = apiHandler("finance:create", async (request, _c, actor) => ok(await applyAdvance(await parseJson(request, applyAdvanceSchema), actor), 201));
