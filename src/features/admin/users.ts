import * as argon2 from "argon2";
import { z } from "zod";
import { AppError, badRequest, notFound } from "@/lib/api/errors";
import type { Actor } from "@/lib/auth/actor";
import { unlockPhone } from "@/lib/auth/throttle";
import { twoFactorRoles } from "@/lib/auth/two-factor-roles";
import { ROLES } from "@/lib/permissions";
import { db } from "@/lib/prisma/client";
import { optionalText, requiredText } from "@/lib/validation";

export const newPassword = z.string().min(8, "At least 8 characters");
export const phoneNumber = z.string().trim().regex(/^\+?\d{10,15}$/, "Enter a valid phone number");

export const userSchema = z.object({
  name: requiredText("Name"),
  phone: phoneNumber,
  email: optionalText,
  role: z.enum(ROLES),
  isActive: z.boolean().default(true),
  password: z.union([newPassword, z.literal("")]).optional(),
});

const PUBLIC = { id: true, name: true, phone: true, email: true, role: true, isActive: true, lastLoginAt: true, totpEnabledAt: true, createdAt: true, updatedAt: true } as const;

export async function listUsers() {
  const [users, roles] = await Promise.all([db().user.findMany({ orderBy: { name: "asc" }, select: PUBLIC }), twoFactorRoles()]);
  return users.map((u) => ({ ...u, needsTwoFactor: roles.some((r) => r === u.role) }));
}

/** Only an owner may create, change or reset an owner: nobody can take over the highest role. */
export function assertMayManage(actor: Actor, ...roles: string[]) {
  if (actor.role !== "OWNER" && roles.includes("OWNER")) throw new AppError(403, "FORBIDDEN", "Only the owner can manage an owner account.");
}

export async function createUser(input: z.infer<typeof userSchema>, actor: Actor) {
  assertMayManage(actor, input.role);
  if (!input.password) throw badRequest("Set a password for the new user.");
  const { password: pw, ...rest } = input;
  return db().user.create({ data: { ...rest, passwordHash: await argon2.hash(pw!) }, select: PUBLIC });
}

/** Changing role or deactivating signs the user out everywhere. */
export async function updateUser(id: string, input: z.infer<typeof userSchema>, actor: Actor) {
  const user = await db().user.findUnique({ where: { id } });
  if (!user) throw notFound("User");
  assertMayManage(actor, user.role, input.role);
  if (id === actor.id && (!input.isActive || input.role !== user.role)) throw badRequest("You cannot change your own role or deactivate yourself.");
  const { password: pw, ...rest } = input;
  const updated = await db().user.update({ where: { id }, data: { ...rest, ...(pw ? { passwordHash: await argon2.hash(pw) } : {}) }, select: PUBLIC });
  if (pw || !input.isActive || input.role !== user.role) await db().userSession.deleteMany({ where: { userId: id } });
  if (pw) await unlockPhone(updated.phone);
  return updated;
}

/** Owners for inquiry assignment (everyone active). */
export function userOptions() {
  return db().user.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, role: true } });
}
