import { verifyToken } from "@/lib/auth/jwt";
import { COOKIE_NAME } from "@/lib/auth/cookies";
import { AppError } from "@/lib/api/errors";
import { can, type Permission } from "@/lib/permissions";
import { needsTwoFactor } from "@/lib/auth/two-factor-roles";
import { db } from "@/lib/prisma/client";

export type { Permission } from "@/lib/permissions";

/** The signed-in user making a request. */
export interface Actor {
  id: string;
  name: string;
  role: string;
}

function cookieValue(request: Request, name: string): string | undefined {
  const header = request.headers.get("cookie");
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}

const tokenOf = (request: Request) => request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1] ?? cookieValue(request, COOKIE_NAME);

/** The id of the session making an already authenticated request. */
export async function sessionJti(request: Request): Promise<string> {
  return (await verifyToken(tokenOf(request) ?? "")).jti;
}

/**
 * Resolves the session from the auth cookie (or a Bearer token for API clients).
 * The session must still exist (logout revokes it) and the user must be active.
 */
export async function resolveActor(request: Request): Promise<Actor | null> {
  const token = tokenOf(request);
  if (!token) return null;
  try {
    const payload = await verifyToken(token);
    const session = await db().userSession.findUnique({
      where: { jti: payload.jti },
      select: { expiresAt: true, user: { select: { id: true, name: true, role: true, isActive: true, totpEnabledAt: true } } },
    });
    if (!session || session.expiresAt < new Date() || !session.user.isActive) return null;
    // Sessions from before two-factor login was required do not count for the roles that need it.
    if (!session.user.totpEnabledAt && (await needsTwoFactor(session.user.role))) return null;
    return { id: session.user.id, name: session.user.name, role: session.user.role };
  } catch {
    return null;
  }
}

export async function requireActor(request: Request, permission: Permission): Promise<Actor> {
  const actor = await resolveActor(request);
  if (!actor) throw new AppError(401, "UNAUTHORIZED", "Please sign in again.");
  if (!can(actor.role, permission)) {
    throw new AppError(403, "FORBIDDEN", "You do not have permission to do this. Ask the owner or general manager for access.");
  }
  return actor;
}
