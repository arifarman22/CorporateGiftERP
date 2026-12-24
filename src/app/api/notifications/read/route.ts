import { z } from "zod";
import { markRead } from "@/features/notifications/server";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";
import { uuid } from "@/lib/validation";

/** POST /api/notifications/read { id? } — one notification, or all of them. */
export const POST = apiHandler("authenticated", async (request, _c, actor) => ok(await markRead(actor, (await parseJson(request, z.object({ id: uuid.optional() }))).id)));
