import { changePassword, passwordSchema } from "@/features/account/profile";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";
import { sessionJti } from "@/lib/auth/actor";

export const PUT = apiHandler("authenticated", async (request, _c, actor) => ok(await changePassword(actor.id, await parseJson(request, passwordSchema), await sessionJti(request))));
