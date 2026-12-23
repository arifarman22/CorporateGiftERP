import { NextResponse } from "next/server";
import { recordAudit } from "@/lib/audit";
import { clearAuthCookie, getAuthCookie } from "@/lib/auth/cookies";
import { verifyToken } from "@/lib/auth/jwt";
import { db } from "@/lib/prisma/client";

export async function POST() {
  const token = await getAuthCookie();
  if (token) {
    try {
      const { jti, sub, name } = await verifyToken(token);
      await db().userSession.deleteMany({ where: { jti } });
      await recordAudit({ userId: sub, userName: name, method: "POST", path: "/api/auth/logout", status: 200, summary: "Signed out" });
    } catch {
      // Token already invalid: still clear the cookie.
    }
  }
  await clearAuthCookie();
  return NextResponse.json({ ok: true });
}
