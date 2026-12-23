import { createCreditNote, creditNoteSchema, listCreditNotes } from "@/features/finance/server";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

export const GET = apiHandler("finance:view", async () => ok(await listCreditNotes()));
/** Credit notes need the approval right (proposal §6). */
export const POST = apiHandler("finance:approve", async (request, _c, actor) => ok(await createCreditNote(await parseJson(request, creditNoteSchema), actor), 201));
