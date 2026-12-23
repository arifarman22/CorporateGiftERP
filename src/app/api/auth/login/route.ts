import { NextResponse } from "next/server";
import { z } from "zod";
import { setAuthCookie } from "@/lib/auth/cookies";
import { signIn } from "@/lib/auth/sign-in";

const Body = z.object({ phone: z.string().trim().min(1), password: z.string().min(1) });

export async function POST(request: Request) {
  try {
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Enter your phone number and password." }, { status: 400 });
    const result = await signIn(parsed.data.phone, parsed.data.password);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    await setAuthCookie(result.token, result.expiresAt);
    return NextResponse.json(result.user);
  } catch (error) {
    console.error("[login]", error);
    return NextResponse.json({ error: "Sign-in failed. Please try again." }, { status: 500 });
  }
}
