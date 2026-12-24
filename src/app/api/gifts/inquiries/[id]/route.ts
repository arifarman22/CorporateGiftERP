import { getInquiry, inquirySchema, updateInquiry } from "@/features/gifts/server/inquiries";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

export const GET = apiHandler("gifts:view", async (_r, { params }: Ctx) => ok(await getInquiry(parseId((await params).id, "Inquiry"))));
export const PUT = apiHandler("gifts:edit", async (request, { params }: Ctx, actor) => ok(await updateInquiry(parseId((await params).id, "Inquiry"), await parseJson(request, inquirySchema), actor)));
