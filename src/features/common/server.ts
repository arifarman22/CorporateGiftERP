import { z } from "zod";
import { AppError, badRequest, notFound } from "@/lib/api/errors";
import type { Actor } from "@/lib/auth/actor";
import { canAccessRecord, ENTITY_TYPES, type RecordAction } from "@/lib/record-access";
import { db } from "@/lib/prisma/client";
import { optionalDate, requiredText } from "@/lib/validation";

export const entityTypeSchema = z.enum(ENTITY_TYPES);

/** Notes and files follow the rights of the record they belong to. */
function assertRecordAccess(actor: Actor, entityType: string, action: RecordAction) {
  if (!canAccessRecord(actor.role, entityType, action)) throw new AppError(403, "FORBIDDEN", "You do not have permission for the notes and files of this record.");
}

// ─── Activities (notes and follow-ups) ───────────────────────────────────────

export const activitySchema = z.object({
  entityType: entityTypeSchema,
  entityId: z.uuid(),
  note: requiredText("Note"),
  followUpDate: optionalDate,
});

export async function listActivities(entityType: string, entityId: string, actor: Actor) {
  assertRecordAccess(actor, entityType, "view");
  return db().activity.findMany({ where: { entityType, entityId }, orderBy: { createdAt: "desc" } });
}

export async function addActivity(input: z.infer<typeof activitySchema>, actor: Actor) {
  assertRecordAccess(actor, input.entityType, "view");
  return db().activity.create({ data: { ...input, userId: actor.id, userName: actor.name } });
}

export async function completeActivity(id: string, actor: Actor) {
  const activity = await db().activity.findUnique({ where: { id } });
  if (!activity) throw notFound("Activity");
  assertRecordAccess(actor, activity.entityType, "view");
  return db().activity.update({ where: { id }, data: { done: !activity.done } });
}

/** Follow-ups due up to a date, not done yet (dashboard). */
export function dueFollowUps(upTo: Date) {
  return db().activity.findMany({ where: { done: false, followUpDate: { lte: upTo } }, orderBy: { followUpDate: "asc" }, take: 50 });
}

// ─── Attachments ─────────────────────────────────────────────────────────────

export const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
const ALLOWED = /^(image\/(png|jpeg|webp|gif)|application\/pdf|application\/vnd\.openxmlformats-officedocument\.(spreadsheetml\.sheet|wordprocessingml\.document)|application\/vnd\.ms-excel|text\/csv)$/;

export async function listAttachments(entityType: string, entityId: string, actor: Actor) {
  assertRecordAccess(actor, entityType, "view");
  return db().attachment.findMany({
    where: { entityType, entityId },
    orderBy: { createdAt: "desc" },
    select: { id: true, fileName: true, mimeType: true, size: true, uploadedBy: true, createdAt: true },
  });
}

export async function addAttachment(entityType: string, entityId: string, file: File, actor: Actor) {
  assertRecordAccess(actor, entityType, "files");
  if (file.size > MAX_ATTACHMENT_BYTES) throw badRequest("Files can be at most 8 MB.");
  if (!ALLOWED.test(file.type)) throw badRequest("Attach images, PDF, Excel, Word or CSV files.");
  const data = new Uint8Array(await file.arrayBuffer());
  return db().attachment.create({
    data: { entityType, entityId, fileName: file.name.slice(0, 200), mimeType: file.type, size: file.size, data, uploadedBy: actor.name },
    select: { id: true, fileName: true },
  });
}

export async function getAttachment(id: string, actor: Actor) {
  const file = await db().attachment.findUnique({ where: { id } });
  if (!file) throw notFound("Attachment");
  assertRecordAccess(actor, file.entityType, "view");
  return file;
}

export async function deleteAttachment(id: string, actor: Actor) {
  const file = await db().attachment.findUnique({ where: { id }, select: { entityType: true } });
  if (!file) throw notFound("Attachment");
  assertRecordAccess(actor, file.entityType, "remove");
  return db().attachment.delete({ where: { id } });
}
