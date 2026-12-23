import { createUser, listUsers, userSchema } from "@/features/admin/users";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

export const GET = apiHandler("admin:view", async () => ok(await listUsers()));
export const POST = apiHandler("admin:create", async (request, _c, actor) => ok(await createUser(await parseJson(request, userSchema), actor), 201));
