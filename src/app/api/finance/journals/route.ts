import { createManualJournal, listJournals, manualJournalSchema } from "@/features/finance/server";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";
import { periodOf } from "@/lib/api/query";
import { businessOf } from "@/lib/business";

export const GET = apiHandler("finance:view", async (request) => ok(await listJournals({ ...periodOf(new URL(request.url)), business: businessOf(request) })));
/** Manual journal voucher: posted at once and never edited (corrections are new entries). */
export const POST = apiHandler("finance:approve", async (request, _c, actor) => ok(await createManualJournal(await parseJson(request, manualJournalSchema), actor), 201));
