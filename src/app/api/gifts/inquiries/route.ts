import { createInquiry, inquirySchema, listInquiries } from "@/features/gifts/server/inquiries";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

export const GET = apiHandler("gifts:view", async () => ok(await listInquiries()));
export const POST = apiHandler("gifts:create", async (request, _c, actor) => ok(await createInquiry(await parseJson(request, inquirySchema), actor), 201));
