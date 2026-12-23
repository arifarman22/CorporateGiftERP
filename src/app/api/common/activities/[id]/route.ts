import { completeActivity } from "@/features/common/server";
import { apiHandler, ok, parseId } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

/** Marks a follow-up done (or not done). */
export const POST = apiHandler("authenticated", async (_r, { params }: Ctx, actor) => ok(await completeActivity(parseId((await params).id, "Activity"), actor)));
