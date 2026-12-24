import { signOutOthers } from "@/features/account/profile";
import { apiHandler, ok } from "@/lib/api/handler";
import { sessionJti } from "@/lib/auth/actor";

/** Signs the user out on every device but this one. */
export const DELETE = apiHandler("authenticated", async (request, _c, actor) => ok(await signOutOthers(actor.id, await sessionJti(request))));
