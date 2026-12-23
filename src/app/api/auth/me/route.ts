import { NextResponse } from "next/server";
import { resolveActor } from "@/lib/auth/actor";
import { initialsOf } from "@/lib/auth/sign-in";
import { db } from "@/lib/prisma/client";

/** The signed-in user. A removed, deactivated or revoked session gets 401 and is signed out. */
export async function GET(request: Request) {
  const actor = await resolveActor(request);
  if (!actor) return NextResponse.json({ error: "Unauthenticated." }, { status: 401 });
  const user = await db().user.findUnique({ where: { id: actor.id }, select: { phone: true } });
  return NextResponse.json({ id: actor.id, name: actor.name, phone: user?.phone ?? "", role: actor.role, initials: initialsOf(actor.name) });
}
