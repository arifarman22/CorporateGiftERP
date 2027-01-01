import { z } from "zod";
import { billSchema, billSubmitSchema, prepareBill, submitBill, withdrawBill } from "@/features/finance/bills";
import { notFound } from "@/lib/api/errors";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";
import { requiredText } from "@/lib/validation";

type Ctx = { params: Promise<{ id: string; action: string }> };

/** POST /api/finance/invoices/:id/bill/prepare | submit | withdraw: the bill of an invoice and its way to the customer. */
export const POST = apiHandler("finance:create", async (request, { params }: Ctx, actor) => {
  const { id: raw, action } = await params;
  const id = parseId(raw, "Invoice");
  switch (action) {
    case "prepare":
      return ok(await prepareBill(id, await parseJson(request, billSchema), actor));
    case "submit":
      return ok(await submitBill(id, await parseJson(request, billSubmitSchema), actor));
    case "withdraw":
      return ok(await withdrawBill(id, (await parseJson(request, z.object({ reason: requiredText("Reason") }))).reason, actor));
    default:
      throw notFound("Action");
  }
});
