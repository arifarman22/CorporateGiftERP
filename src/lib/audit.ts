import type { Prisma } from "@/generated/prisma/client";
import type { Actor } from "@/lib/auth/actor";
import { auditSnapshot, diffRecords } from "@/lib/audit-changes";
import { db } from "@/lib/prisma/client";

const SECRET_KEYS = /password|token|secret/i;

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SECRET_KEYS.test(k) ? "[hidden]" : redact(v)]));
  }
  return value;
}

/** Reads a JSON request body for the audit log without consuming it for the handler. */
export async function auditPayload(request: Request): Promise<unknown> {
  if (request.method === "GET" || request.method === "HEAD") return null;
  if (!request.headers.get("content-type")?.includes("application/json")) return null;
  try {
    return redact(await request.clone().json());
  } catch {
    return null;
  }
}

/** Records a change (anything but GET) in the audit log. Failures never break the request. */
export async function auditRequest(request: Request, response: Response, actor: Actor | null, payload?: unknown, before?: unknown) {
  if (request.method === "GET" || request.method === "HEAD") return;
  // Reading a notification is not a business change.
  if (new URL(request.url).pathname.startsWith("/api/notifications")) return;
  const after = before !== undefined && response.status < 400 ? await auditSnapshot(request, actor?.id) : undefined;
  const changes = after === undefined ? [] : diffRecords(before, after);
  await recordAudit({
    userId: actor?.id ?? null,
    userName: actor?.name ?? "Unknown user",
    method: request.method,
    path: new URL(request.url).pathname,
    status: response.status,
    payload: payload ?? undefined,
    changes: changes.length ? changes : undefined,
  });
}

export async function recordAudit(entry: { userId: string | null; userName: string; method: string; path: string; status: number; summary?: string; payload?: unknown; changes?: unknown }) {
  try {
    await db().auditLog.create({ data: { ...entry, payload: (entry.payload ?? undefined) as Prisma.InputJsonValue | undefined, changes: (entry.changes ?? undefined) as Prisma.InputJsonValue | undefined } });
  } catch (error) {
    console.error("[audit] could not record", error);
  }
}
