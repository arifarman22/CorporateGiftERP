import { getQuotation, quotationUpdateSchema, updateQuotation } from "@/features/gifts/server/quotations";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

export const GET = apiHandler("gifts:view", async (_r, { params }: Ctx) => ok(await getQuotation(parseId((await params).id, "Quotation"))));
export const PUT = apiHandler("gifts:edit", async (request, { params }: Ctx) => ok(await updateQuotation(parseId((await params).id, "Quotation"), await parseJson(request, quotationUpdateSchema))));
