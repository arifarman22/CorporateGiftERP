import { createQuotationFromInquiry, newQuotationSchema } from "@/features/gifts/server/quotations";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

/** Prices the costed inquiry by margin or markup into a draft quotation. */
export const POST = apiHandler("gifts:create", async (request, { params }: Ctx, actor) =>
  ok(await createQuotationFromInquiry(parseId((await params).id, "Inquiry"), await parseJson(request, newQuotationSchema), actor), 201),
);
