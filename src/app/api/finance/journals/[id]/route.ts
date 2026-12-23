import { getJournal } from "@/features/finance/server";
import { apiHandler, ok, parseId } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

export const GET = apiHandler("finance:view", async (_r, { params }: Ctx) => ok(await getJournal(parseId((await params).id, "Journal entry"))));
