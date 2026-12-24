import { unstable_rethrow } from "next/navigation";
import { z, ZodError, type ZodType } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { auditPayload, auditRequest } from "@/lib/audit";
import { auditSnapshot } from "@/lib/audit-changes";
import { requireActor, type Actor, type Permission } from "@/lib/auth/actor";
import { AppError, badRequest, notFound, type ApiErrorBody } from "./errors";

type Handler<C> = (request: Request, context: C, actor: Actor) => Promise<Response>;

/**
 * Wraps a route handler with authentication, the permission check, the audit log
 * and uniform `{ data } | { error }` responses.
 */
export function apiHandler<C>(permission: Permission, handler: Handler<C>) {
  return async (request: Request, context: C): Promise<Response> => {
    let actor: Actor | null = null;
    let payload: unknown = null;
    try {
      actor = await requireActor(request, permission);
      payload = await auditPayload(request);
      const before = await auditSnapshot(request, actor.id);
      const response = await handler(request, context, actor);
      await auditRequest(request, response, actor, payload, before);
      return response;
    } catch (error) {
      unstable_rethrow(error);
      const response = toErrorResponse(error);
      if (actor) await auditRequest(request, response, actor, payload);
      return response;
    }
  };
}

/** Prisma Decimals become plain numbers in API responses (money is 2–4 decimals, well within double precision). */
function toPlain(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Prisma.Decimal.isDecimal(value)) return (value as Prisma.Decimal).toNumber();
  if (value instanceof Date) return value;
  if (value instanceof Uint8Array) return undefined;
  if (Array.isArray(value)) return value.map(toPlain);
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) out[key] = toPlain(v);
  return out;
}

export function ok<T>(data: T, status = 200): Response {
  return Response.json({ data: toPlain(data) }, { status });
}

export function noContent(): Response {
  return new Response(null, { status: 204 });
}

export async function parseJson<T>(request: Request, schema: ZodType<T>): Promise<T> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw badRequest("Request body must be valid JSON.");
  }
  return schema.parse(body);
}

const idSchema = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Validates a UUID path parameter; malformed ids are reported as not found. */
export function parseId(value: string, entity: string): string {
  if (!idSchema.test(value)) throw notFound(entity);
  return value;
}

function errorResponse(status: number, body: ApiErrorBody): Response {
  return Response.json(body, { status });
}

export function toErrorResponse(error: unknown): Response {
  if (error instanceof AppError) {
    return errorResponse(error.status, { error: { code: error.code, message: error.message, details: error.details } });
  }
  if (error instanceof ZodError) {
    const flattened = z.flattenError(error);
    const firstField = Object.entries(flattened.fieldErrors as Record<string, string[]>)[0];
    return errorResponse(400, {
      error: {
        code: "VALIDATION_ERROR",
        message: flattened.formErrors[0] ?? (firstField ? `${firstField[0]}: ${firstField[1][0]}` : "Please correct the highlighted fields."),
        fieldErrors: flattened.fieldErrors as Record<string, string[]>,
      },
    });
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    switch (error.code) {
      case "P2002":
        return errorResponse(409, { error: { code: "CONFLICT", message: "A record with the same code or number already exists." } });
      case "P2003":
        return errorResponse(409, { error: { code: "IN_USE", message: "This record is used by other records and cannot be changed or removed." } });
      case "P2025":
        return errorResponse(404, { error: { code: "NOT_FOUND", message: "Record not found." } });
    }
  }
  console.error("[api] unhandled error", error);
  return errorResponse(500, { error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred. Please try again." } });
}
