import {
  addOrderExpense,
  createDelivery,
  createInvoice,
  createOrderPurchase,
  deliverySchema,
  expenseSchema,
  invoiceSchema,
  orderAdvanceSchema,
  orderPoSchema,
  orderStatusSchema,
  purchasePlan,
  receiveAdvance,
  releaseOrder,
  releaseSchema,
  reserveForOrder,
  reserveSchema,
  setOrderStatus,
} from "@/features/gifts/server/orders";
import { badRequest, notFound } from "@/lib/api/errors";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";
import { requireActor } from "@/lib/auth/actor";

type Ctx = { params: Promise<{ id: string; action: string }> };

/** GET /api/gifts/orders/:id/plan?warehouseId= — purchase planning (demand less stock). */
export const GET = apiHandler("gifts:view", async (request, { params }: Ctx) => {
  const { id, action } = await params;
  if (action !== "plan") throw notFound("Report");
  const warehouseId = new URL(request.url).searchParams.get("warehouseId");
  if (!warehouseId) throw badRequest("Choose a warehouse.");
  return ok(await purchasePlan(parseId(id, "Order"), parseId(warehouseId, "Warehouse")));
});

/**
 * POST /api/gifts/orders/:id/<action>
 * status | release | advances | purchase-orders | reserve | expenses | deliveries | invoices
 */
export const POST = apiHandler("authenticated", async (request, { params }: Ctx, actor) => {
  const { id: raw, action } = await params;
  const id = parseId(raw, "Order");
  switch (action) {
    case "status":
      await requireActor(request, "gifts:approve");
      return ok(await setOrderStatus(id, await parseJson(request, orderStatusSchema), actor));
    case "release":
      await requireActor(request, "gifts:approve");
      return ok(await releaseOrder(id, await parseJson(request, releaseSchema), actor));
    case "advances":
      await requireActor(request, "finance:create");
      return ok(await receiveAdvance(id, await parseJson(request, orderAdvanceSchema), actor), 201);
    case "purchase-orders":
      await requireActor(request, "purchase:create");
      return ok(await createOrderPurchase(id, await parseJson(request, orderPoSchema), actor), 201);
    case "reserve":
      await requireActor(request, "inventory:edit");
      return ok(await reserveForOrder(id, await parseJson(request, reserveSchema)));
    case "expenses":
      await requireActor(request, "purchase:create");
      return ok(await addOrderExpense(id, await parseJson(request, expenseSchema), actor), 201);
    case "deliveries":
      await requireActor(request, "inventory:create");
      return ok(await createDelivery(id, await parseJson(request, deliverySchema), actor), 201);
    case "invoices":
      await requireActor(request, "finance:create");
      return ok(await createInvoice(id, await parseJson(request, invoiceSchema), actor), 201);
    default:
      throw notFound("Action");
  }
});
