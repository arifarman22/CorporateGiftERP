import { notFound } from "@/lib/api/errors";
import type { Actor } from "@/lib/auth/actor";
import { assertMayManage } from "@/features/admin/users";
import { db } from "@/lib/prisma/client";

/** Lost phone: removes the authenticator and signs the user out; the next sign-in sets up a new one. */
export async function resetTwoFactor(id: string, actor: Actor) {
  const user = await db().user.findUnique({ where: { id }, select: { role: true } });
  if (!user) throw notFound("User");
  assertMayManage(actor, user.role);
  await db().$transaction([
    db().user.update({ where: { id }, data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null } }),
    db().userSession.deleteMany({ where: { userId: id } }),
  ]);
  return { id };
}
