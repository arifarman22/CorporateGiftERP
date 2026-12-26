import {
  acceptQuotation,
  acceptSchema,
  decideQuotation,
  decisionSchema,
  rejectQuotation,
  rejectSchema,
  reviseQuotation,
  sendQuotation,
  submitQuotation,
} from "@/features/gifts/server/quotations";
import { notFound } from "@/lib/api/errors";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";
import { requireActor } from "@/lib/auth/actor";

type Ctx = { params: Promise<{ id: string; action: string }> };

/**
 * POST /api/gifts/quotations/:id/submit | decide | send | revise | reject | accept
 * - submit: draft → pending approval in stages, or approved when no stage is needed
 * - decide: { approve, reason } — owner / GM approval (gifts:approve)
 * - send, revise (new version), reject { reason } (customer said no), accept { customerPoNo, … } → sales order
 */
export const POST = apiHandler("gifts:edit", async (request, { params }: Ctx, actor) => {
  const { id: raw, action } = await params;
  const id = parseId(raw, "Quotation");
  switch (action) {
    case "submit":
      return ok(await submitQuotation(id, actor));
    case "decide":
      await requireActor(request, "gifts:approve");
      return ok(await decideQuotation(id, await parseJson(request, decisionSchema), actor));
    case "send":
      return ok(await sendQuotation(id, actor));
    case "revise":
      return ok(await reviseQuotation(id, actor), 201);
    case "reject":
      return ok(await rejectQuotation(id, await parseJson(request, rejectSchema), actor));
    case "accept":
      await requireActor(request, "gifts:create");
      return ok(await acceptQuotation(id, await parseJson(request, acceptSchema), actor), 201);
    default:
      throw notFound("Action");
  }
});
