import { cancelPurchaseOrder, cancelSchema, decidePurchaseOrder, poDecisionSchema, poDetailsSchema, receiveGoods, receiveSchema, updatePoDetails } from "@/features/purchase/server";
import { notFound } from "@/lib/api/errors";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";
import { requireActor } from "@/lib/auth/actor";

type Ctx = { params: Promise<{ id: string; action: string }> };

/** POST /api/purchase/orders/:id/receive | details | decide | cancel */
export const POST = apiHandler("purchase:view", async (request, { params }: Ctx, actor) => {
  const { id: raw, action } = await params;
  const id = parseId(raw, "Purchase order");
  switch (action) {
    case "receive":
      await requireActor(request, "purchase:edit");
      return ok(await receiveGoods(id, await parseJson(request, receiveSchema), actor), 201);
    case "details":
      await requireActor(request, "purchase:edit");
      return ok(await updatePoDetails(id, await parseJson(request, poDetailsSchema), actor));
    // Who may decide depends on the waiting stage; decideApproval checks it.
    case "decide":
      return ok(await decidePurchaseOrder(id, await parseJson(request, poDecisionSchema), actor));
    case "cancel":
      await requireActor(request, "purchase:edit");
      return ok(await cancelPurchaseOrder(id, (await parseJson(request, cancelSchema)).reason));
    default:
      throw notFound("Action");
  }
});
