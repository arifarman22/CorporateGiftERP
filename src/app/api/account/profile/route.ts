import { getProfile, profileSchema, updateProfile } from "@/features/account/profile";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

/** The signed-in user's own details. */
export const GET = apiHandler("authenticated", async (_r, _c, actor) => ok(await getProfile(actor.id)));
export const PUT = apiHandler("authenticated", async (request, _c, actor) => ok(await updateProfile(actor.id, await parseJson(request, profileSchema))));
