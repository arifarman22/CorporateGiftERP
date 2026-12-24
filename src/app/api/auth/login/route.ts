import { NextResponse } from "next/server";
import { z } from "zod";
import { setAuthCookie } from "@/lib/auth/cookies";
import { signIn } from "@/lib/auth/sign-in";
import { clientIp } from "@/lib/auth/throttle";

const Body = z.object({ phone: z.string().trim().min(1).max(40), password: z.string().min(1).max(200), code: z.string().trim().max(10).optional() });

/** Answers the user, or { error, step } when an authenticator code ("code") or its set-up ("setup") is next. */
export async function POST(request: Request) {
  try {
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Enter your phone number and password." }, { status: 400 });
    const result = await signIn({ ...parsed.data, ip: clientIp(request) });
    if (!result.ok) {
      const { ok: _ok, status, ...body } = result;
      return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
    }
    await setAuthCookie(result.token, result.expiresAt);
    return NextResponse.json(result.user);
  } catch (error) {
    console.error("[login]", error);
    return NextResponse.json({ error: "Sign-in failed. Please try again." }, { status: 500 });
  }
}
