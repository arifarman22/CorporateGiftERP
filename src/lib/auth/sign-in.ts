import * as argon2 from "argon2";
import { recordAudit } from "@/lib/audit";
import { signToken } from "@/lib/auth/jwt";
import { db } from "@/lib/prisma/client";

export const initialsOf = (name: string) =>
  name
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

/** Checks phone + password and opens a revocable session. Success and failure are audited. */
export async function signIn(phone: string, password: string) {
  const user = await db().user.findUnique({ where: { phone } });
  const audit = (status: number) => recordAudit({ userId: user?.id ?? null, userName: user?.name ?? "Unknown user", method: "POST", path: "/api/auth/login", status, summary: status === 200 ? "Signed in" : "Sign-in failed" });
  if (!user || !user.isActive || !(await argon2.verify(user.passwordHash, password))) {
    await audit(401);
    return { ok: false as const, status: 401, error: "Invalid phone number or password." };
  }
  const { token, jti, expiresAt } = await signToken({ sub: user.id, name: user.name, phone: user.phone, role: user.role, isMaster: user.role === "OWNER" });
  await db().userSession.create({ data: { userId: user.id, jti, expiresAt } });
  await db().user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await audit(200);
  return { ok: true as const, token, expiresAt, user: { id: user.id, name: user.name, phone: user.phone, role: user.role, initials: initialsOf(user.name) } };
}
