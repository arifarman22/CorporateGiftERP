import * as argon2 from "argon2";
import { toDataURL } from "qrcode";
import { recordAudit } from "@/lib/audit";
import { signToken } from "@/lib/auth/jwt";
import { clearAttempts, refundAttempt, takeAttempt } from "@/lib/auth/throttle";
import { matchTotp, newTotpSecret, openSecret, otpauthUri, sealSecret } from "@/lib/auth/totp";
import { needsTwoFactor } from "@/lib/auth/two-factor-roles";
import { db } from "@/lib/prisma/client";

export const initialsOf = (name: string) =>
  name
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

let decoy: Promise<string> | undefined;

/**
 * Checks phone + password, then the authenticator code for the roles that need one, and opens a
 * revocable session. Someone who has not set it up yet gets a QR code to set it up;
 * the first correct code switches it on. Attempts are limited and audited.
 */
export async function signIn(input: { phone: string; password: string; code?: string; ip: string | null }) {
  const { phone, password, code, ip } = input;
  const user = await db().user.findUnique({ where: { phone } });
  const audit = (status: number, summary: string) => recordAudit({ userId: user?.id ?? null, userName: user?.name ?? "Unknown user", method: "POST", path: "/api/auth/login", status, summary });
  const refuse = async (status: number, error: string, summary: string) => {
    await audit(status, summary);
    return { ok: false as const, status, error };
  };

  if (!(await takeAttempt(phone, ip))) return refuse(429, "Too many sign-in attempts. Try again in 15 minutes.", "Sign-in blocked: too many attempts");
  // Unknown numbers take as long as wrong passwords, so the answer time does not reveal who has a login.
  const hash = user?.passwordHash ?? (await (decoy ??= argon2.hash("no such user")));
  const passwordOk = await argon2.verify(hash, password);
  if (!user || !user.isActive || !passwordOk) return refuse(401, "Invalid phone number or password.", "Sign-in failed");

  if (await needsTwoFactor(user.role)) {
    if (!code) {
      await refundAttempt(phone, ip);
      if (user.totpEnabledAt) return { ok: false as const, status: 401, error: "Enter the 6-digit code from your authenticator app.", step: "code" as const };
      // A new secret every time: one shown earlier, perhaps to someone else, never becomes valid.
      const secret = newTotpSecret();
      await db().user.update({ where: { id: user.id }, data: { totpSecret: sealSecret(secret), totpLastStep: null } });
      return { ok: false as const, status: 401, error: "Set up two-factor login to continue.", step: "setup" as const, secret, qr: await toDataURL(otpauthUri(secret, user.phone), { margin: 1, width: 200 }) };
    }
    let secret: string | null = null;
    try {
      secret = user.totpSecret && openSecret(user.totpSecret);
    } catch (error) {
      console.error("[login] the two-factor secret cannot be read", error);
      return refuse(500, "This server uses a different JWT_PRIVATE_KEY from the one two-factor login was set up with. Use the same key, or reset two-factor login for this user.", "Sign-in failed: two-factor secret does not match JWT_PRIVATE_KEY");
    }
    const step = secret ? matchTotp(secret, code) : null;
    // Each code works once: the step may only move forward.
    const used =
      step !== null &&
      (await db().user.updateMany({
        where: { id: user.id, totpSecret: user.totpSecret, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] },
        data: { totpLastStep: step, totpEnabledAt: user.totpEnabledAt ?? new Date() },
      }));
    if (!used || used.count !== 1) return refuse(401, "That code is not correct. Wait for the next one and try again.", "Sign-in failed: wrong two-factor code");
    if (!user.totpEnabledAt) await audit(200, "Two-factor login switched on");
  }

  const { token, jti, expiresAt } = await signToken({ sub: user.id, name: user.name, phone: user.phone, role: user.role, isMaster: user.role === "OWNER" });
  await db().userSession.create({ data: { userId: user.id, jti, expiresAt } });
  await db().user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await clearAttempts(phone, ip);
  await audit(200, "Signed in");
  return { ok: true as const, token, expiresAt, user: { id: user.id, name: user.name, phone: user.phone, role: user.role, initials: initialsOf(user.name) } };
}
