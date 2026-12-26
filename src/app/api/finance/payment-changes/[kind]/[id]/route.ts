import { decidePaymentChange, changeDecisionSchema, paymentChanges, paymentChangeSchema, requestPaymentChange, type PaymentKind } from "@/features/finance/payment-changes";
import { notFound } from "@/lib/api/errors";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";

type Ctx = { params: Promise<{ kind: string; id: string }> };

const KINDS: Record<string, PaymentKind> = { payment: "SUPPLIER_PAYMENT", receipt: "CUSTOMER_RECEIPT" };
async function read(params: Ctx["params"]) {
  const { kind, id } = await params;
  if (!Object.hasOwn(KINDS, kind)) throw notFound("Payment");
  return [KINDS[kind], parseId(id, "Payment")] as const;
}

/** /api/finance/payment-changes/payment|receipt/:id — its changes; POST asks for one, PUT decides the waiting one. */
export const GET = apiHandler("finance:view", async (_r, { params }: Ctx) => ok(await paymentChanges(...(await read(params)))));
export const POST = apiHandler("finance:edit", async (request, { params }: Ctx, actor) => ok(await requestPaymentChange(...(await read(params)), await parseJson(request, paymentChangeSchema), actor), 201));
// Who may decide depends on the waiting stage; decideApproval checks it.
export const PUT = apiHandler("finance:view", async (request, { params }: Ctx, actor) => ok(await decidePaymentChange(...(await read(params)), await parseJson(request, changeDecisionSchema), actor)));
