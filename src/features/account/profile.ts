import * as argon2 from "argon2";
import { z } from "zod";
import { AppError, badRequest, notFound } from "@/lib/api/errors";
import { clearAttempts, takeAttempt, unlockPhone } from "@/lib/auth/throttle";
import { needsTwoFactor } from "@/lib/auth/two-factor-roles";
import { db } from "@/lib/prisma/client";
import { newPassword, phoneNumber } from "@/features/admin/users";
import { requiredText } from "@/lib/validation";

/** What people may change about themselves. The role and active state stay with the administrator. */
export const profileSchema = z.object({
  name: requiredText("Name"),
  phone: phoneNumber,
  email: z.union([z.literal("").transform(() => null), z.null(), z.email("Enter a valid email address")]),
  /** Needed only for another phone number, because that number signs in. */
  currentPassword: z.string().optional(),
});

export const passwordSchema = z.object({
  currentPassword: z.string().min(1, "Enter your current password"),
  newPassword,
});

export async function getProfile(id: string) {
  const user = await db().user.findUnique({
    where: { id },
    select: { id: true, name: true, phone: true, email: true, role: true, lastLoginAt: true, _count: { select: { sessions: { where: { expiresAt: { gt: new Date() } } } } } },
  });
  if (!user) throw notFound("User");
  const { _count, ...rest } = user;
  return { ...rest, twoFactor: await needsTwoFactor(user.role), sessions: _count.sessions };
}

/** Someone at an unlocked computer must not guess the password here: counted apart from sign-in, so it cannot lock the user out. */
async function requirePassword(user: { id: string; passwordHash: string }, password: string | undefined) {
  if (!password) throw badRequest("Enter your current password.");
  const key = `profile:${user.id}`;
  if (!(await takeAttempt(key, null))) throw new AppError(429, "TOO_MANY_ATTEMPTS", "Too many wrong passwords. Try again in 15 minutes.");
  if (!(await argon2.verify(user.passwordHash, password))) throw badRequest("Your current password is not correct.");
  await clearAttempts(key, null);
}

export async function updateProfile(id: string, input: z.infer<typeof profileSchema>) {
  const user = await db().user.findUnique({ where: { id } });
  if (!user) throw notFound("User");
  const { currentPassword, ...data } = input;
  if (data.phone !== user.phone) {
    await requirePassword(user, currentPassword);
    if (await db().user.findUnique({ where: { phone: data.phone }, select: { id: true } })) throw badRequest("Another account already uses this mobile number.");
  }
  await db().user.update({ where: { id }, data });
  return getProfile(id);
}

/** A new password signs out every other device; `jti` is the session that stays. */
export async function changePassword(id: string, input: z.infer<typeof passwordSchema>, jti: string) {
  const user = await db().user.findUnique({ where: { id } });
  if (!user) throw notFound("User");
  await requirePassword(user, input.currentPassword);
  if (input.newPassword === input.currentPassword) throw badRequest("Choose a password different from the current one.");
  await db().$transaction([
    db().user.update({ where: { id }, data: { passwordHash: await argon2.hash(input.newPassword) } }),
    db().userSession.deleteMany({ where: { userId: id, jti: { not: jti } } }),
  ]);
  await unlockPhone(user.phone);
  return { id };
}

export async function signOutOthers(id: string, jti: string) {
  const { count } = await db().userSession.deleteMany({ where: { userId: id, jti: { not: jti } } });
  return { count };
}
