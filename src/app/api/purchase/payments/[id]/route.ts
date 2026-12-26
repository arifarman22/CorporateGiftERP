import { getSupplierPayment } from "@/features/purchase/server";
import { apiHandler, ok, parseId } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

export const GET = apiHandler("finance:view", async (_r, { params }: Ctx) => ok(await getSupplierPayment(parseId((await params).id, "Payment"))));
