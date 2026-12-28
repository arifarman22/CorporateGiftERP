import { saveSecurity, securitySchema } from "@/features/admin/two-factor";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";
import { twoFactorRoles } from "@/lib/auth/two-factor-roles";

/** Which roles need two-factor login. Only the owner may change it. */
export const GET = apiHandler("admin:view", async () => ok({ twoFactorRoles: await twoFactorRoles() }));
export const PUT = apiHandler("admin:edit", async (request, _c, actor) => ok(await saveSecurity(await parseJson(request, securitySchema), actor)));
