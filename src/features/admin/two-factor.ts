import { z } from "zod";
import { AppError, notFound } from "@/lib/api/errors";
import type { Actor } from "@/lib/auth/actor";
import { assertMayManage } from "@/features/admin/users";
import { twoFactorRoles } from "@/lib/auth/two-factor-roles";
import { TWO_FACTOR_ROLES } from "@/lib/permissions";
import { db } from "@/lib/prisma/client";

export const securitySchema = z.object({ twoFactorRoles: z.array(z.enum(TWO_FACTOR_ROLES)) });

/** Sessions opened with the password alone end when their role starts to need a code. Authenticators already set up are kept. */
export async function saveSecurity(input: z.infer<typeof securitySchema>, actor: Actor) {
  if (actor.role !== "OWNER") throw new AppError(403, "FORBIDDEN", "Only the owner can change two-factor login.");
  const before = await twoFactorRoles();
  const added = input.twoFactorRoles.filter((r) => !before.includes(r));
  await db().$transaction([
    db().setting.upsert({ where: { key: "security" }, create: { key: "security", value: input }, update: { value: input } }),
    db().userSession.deleteMany({ where: { user: { role: { in: added } } } }),
  ]);
  return input;
}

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
