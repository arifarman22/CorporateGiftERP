import { TWO_FACTOR_ROLES, type TwoFactorRole } from "@/lib/permissions";
import { db } from "@/lib/prisma/client";

/** Used until the owner saves a choice under Administration › Settings. */
const DEFAULT_ROLES: TwoFactorRole[] = ["OWNER", "GENERAL_MANAGER"];

/** The roles that must enter an authenticator code at sign-in, as the owner set them. */
export async function twoFactorRoles(): Promise<TwoFactorRole[]> {
  const row = await db().setting.findUnique({ where: { key: "security" } });
  const saved = (row?.value as { twoFactorRoles?: unknown } | undefined)?.twoFactorRoles;
  return Array.isArray(saved) ? TWO_FACTOR_ROLES.filter((r) => saved.includes(r)) : DEFAULT_ROLES;
}

/** Roles that can never need a code are answered without asking the database. */
export async function needsTwoFactor(role: string): Promise<boolean> {
  return (TWO_FACTOR_ROLES as readonly string[]).includes(role) && ((await twoFactorRoles()) as string[]).includes(role);
}
