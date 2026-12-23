import { db } from "@/lib/prisma/client";

/**
 * Sign-in attempt limits per 15 minutes, kept in the database so every server instance shares
 * them. The per-phone limit is wider than the per-phone-and-address one: a stranger guessing
 * from elsewhere does not immediately lock the real user out.
 */
const WINDOW_MINUTES = 15;
const LIMITS = { pair: 5, phone: 20, ip: 50 };

const keysFor = (phone: string, ip: string | null) => [
  { key: `pair:${phone}|${ip ?? "unknown"}`, limit: LIMITS.pair },
  { key: `phone:${phone}`, limit: LIMITS.phone },
  // Without a known address everyone would share one counter.
  ...(ip ? [{ key: `ip:${ip}`, limit: LIMITS.ip }] : []),
];

/** Counts the attempt before the password is checked (atomic, so parallel guesses all count). */
export async function takeAttempt(phone: string, ip: string | null): Promise<boolean> {
  let allowed = true;
  for (const { key, limit } of keysFor(phone, ip)) {
    const [row] = await db().$queryRaw<{ attempts: number }[]>`
      INSERT INTO "LoginThrottle" ("key", "attempts", "windowStart") VALUES (${key}, 1, (now() AT TIME ZONE 'UTC'))
      ON CONFLICT ("key") DO UPDATE SET
        "attempts" = CASE WHEN "LoginThrottle"."windowStart" < (now() AT TIME ZONE 'UTC') - make_interval(mins => ${WINDOW_MINUTES}::int) THEN 1 ELSE "LoginThrottle"."attempts" + 1 END,
        "windowStart" = CASE WHEN "LoginThrottle"."windowStart" < (now() AT TIME ZONE 'UTC') - make_interval(mins => ${WINDOW_MINUTES}::int) THEN (now() AT TIME ZONE 'UTC') ELSE "LoginThrottle"."windowStart" END
      RETURNING "attempts"`;
    if (row.attempts > limit) allowed = false;
  }
  return allowed;
}

/** Gives one attempt back: the password was right and only the code is still to come. */
export async function refundAttempt(phone: string, ip: string | null) {
  await db().loginThrottle.updateMany({ where: { key: { in: keysFor(phone, ip).map((k) => k.key) }, attempts: { gt: 0 } }, data: { attempts: { decrement: 1 } } });
}

/** After a complete sign-in: forget this user's failures and tidy old counters. */
export async function clearAttempts(phone: string, ip: string | null) {
  await refundAttempt(phone, ip);
  await db().loginThrottle.deleteMany({ where: { OR: [{ key: { in: keysFor(phone, null).map((k) => k.key).concat(`pair:${phone}|${ip ?? "unknown"}`) } }, { windowStart: { lt: new Date(Date.now() - 86_400_000) } }] } });
}

/** An administrator set a new password: let the user in straight away. */
export async function unlockPhone(phone: string) {
  await db().loginThrottle.deleteMany({ where: { OR: [{ key: `phone:${phone}` }, { key: { startsWith: `pair:${phone}|` } }] } });
}

/** Caller's address as reported by the hosting proxy. */
export function clientIp(request: Request): string | null {
  return request.headers.get("x-real-ip")?.trim() || request.headers.get("x-forwarded-for")?.split(",")[0].trim() || null;
}
