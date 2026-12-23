import { resetTwoFactor } from "@/features/admin/two-factor";
import { apiHandler, ok, parseId } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

/** Resets two-factor login after a lost phone. */
export const DELETE = apiHandler("admin:edit", async (_r, { params }: Ctx, actor) => ok(await resetTwoFactor(parseId((await params).id, "User"), actor)));
