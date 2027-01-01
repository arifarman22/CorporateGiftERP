import {
  acceptQuotation,
  acceptSchema,
  decideQuotation,
  decisionSchema,
  printSchema,
  rejectQuotation,
  rejectSchema,
  reviseQuotation,
  sendQuotation,
  setQuotationPrint,
  submitQuotation,
} from "@/features/gifts/server/quotations";
import { notFound } from "@/lib/api/errors";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";
import { requireActor } from "@/lib/auth/actor";

type Ctx = { params: Promise<{ id: string; action: string }> };

/**
 * POST /api/gifts/quotations/:id/submit | decide | send | revise | reject | accept | print
 * - submit: draft → pending approval in stages, or approved when no stage is needed
 * - decide: { approve, reason } — by whoever the waiting stage is for
 * - print: { showVat } — prices on the PDF with or without VAT
 * - send, revise (new version), reject { reason } (customer said no), accept { customerPoNo, … } → sales order
 */
export const POST = apiHandler("gifts:view", async (request, { params }: Ctx, actor) => {
  const { id: raw, action } = await params;
  const id = parseId(raw, "Quotation");
  // Who may decide depends on the waiting stage; decideApproval checks it. The rest needs the right to edit.
  if (action !== "decide") await requireActor(request, "gifts:edit");
  switch (action) {
    case "submit":
      return ok(await submitQuotation(id, actor));
    case "decide":
      return ok(await decideQuotation(id, await parseJson(request, decisionSchema), actor));
    case "send":
      return ok(await sendQuotation(id, actor));
    case "revise":
      return ok(await reviseQuotation(id, actor), 201);
    case "print":
      return ok(await setQuotationPrint(id, await parseJson(request, printSchema)));
    case "reject":
      return ok(await rejectQuotation(id, await parseJson(request, rejectSchema), actor));
    case "accept":
      await requireActor(request, "gifts:create");
      return ok(await acceptQuotation(id, await parseJson(request, acceptSchema), actor), 201);
    default:
      throw notFound("Action");
  }
});
