import { inquiryStatusSchema, setInquiryStatus } from "@/features/gifts/server/inquiries";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

/** { status: "LOST", reason } or { status: "NEW" } (reopen). */
export const POST = apiHandler("gifts:edit", async (request, { params }: Ctx) => ok(await setInquiryStatus(parseId((await params).id, "Inquiry"), await parseJson(request, inquiryStatusSchema))));
