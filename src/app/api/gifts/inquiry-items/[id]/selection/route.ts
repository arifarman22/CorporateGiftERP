import { selectionSchema, selectOffers } from "@/features/gifts/server/inquiries";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

/** { selections: [{ offerId, qty }], reason } — one or more suppliers for the line. */
export const POST = apiHandler("gifts:edit", async (request, { params }: Ctx) => ok(await selectOffers(parseId((await params).id, "Inquiry item"), await parseJson(request, selectionSchema))));
