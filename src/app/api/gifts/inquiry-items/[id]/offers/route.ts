import { addOffer, offerSchema } from "@/features/gifts/server/inquiries";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

export const POST = apiHandler("gifts:edit", async (request, { params }: Ctx) => ok(await addOffer(parseId((await params).id, "Inquiry item"), await parseJson(request, offerSchema)), 201));
