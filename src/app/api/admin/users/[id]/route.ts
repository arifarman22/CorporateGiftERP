import { updateUser, userSchema } from "@/features/admin/users";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

export const PUT = apiHandler("admin:edit", async (request, { params }: Ctx, actor) => ok(await updateUser(parseId((await params).id, "User"), await parseJson(request, userSchema), actor)));
