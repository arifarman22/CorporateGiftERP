import { createSupplierPayment, listSupplierPayments, supplierPaymentSchema } from "@/features/purchase/server";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";
import { businessOf } from "@/lib/business";

export const GET = apiHandler("finance:view", async (request) => ok(await listSupplierPayments(businessOf(request))));
export const POST = apiHandler("finance:create", async (request, _c, actor) => ok(await createSupplierPayment(await parseJson(request, supplierPaymentSchema), actor), 201));
