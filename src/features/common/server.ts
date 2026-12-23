import { z } from "zod";
import { badRequest, notFound } from "@/lib/api/errors";
import type { Actor } from "@/lib/auth/actor";
import { db } from "@/lib/prisma/client";
import { optionalDate, requiredText } from "@/lib/validation";

/** Record kinds that can carry activities and attachments. */
export const ENTITY_TYPES = [
  "GIFT_INQUIRY",
  "GIFT_QUOTATION",
  "GIFT_SAMPLE",
  "GIFT_ORDER",
  "GIFT_DELIVERY",
  "GIFT_INVOICE",
  "PURCHASE_ORDER",
  "GOODS_RECEIPT",
  "CUSTOMER",
  "SUPPLIER",
  "PRODUCT",
] as const;
export const entityTypeSchema = z.enum(ENTITY_TYPES);

// ─── Activities (notes and follow-ups) ───────────────────────────────────────

export const activitySchema = z.object({
  entityType: entityTypeSchema,
  entityId: z.uuid(),
  note: requiredText("Note"),
  followUpDate: optionalDate,
});

export function listActivities(entityType: string, entityId: string) {
  return db().activity.findMany({ where: { entityType, entityId }, orderBy: { createdAt: "desc" } });
}

export function addActivity(input: z.infer<typeof activitySchema>, actor: Actor) {
  return db().activity.create({ data: { ...input, userId: actor.id, userName: actor.name } });
}

export async function completeActivity(id: string) {
  const activity = await db().activity.findUnique({ where: { id } });
  if (!activity) throw notFound("Activity");
  return db().activity.update({ where: { id }, data: { done: !activity.done } });
}

/** Follow-ups due up to a date, not done yet (dashboard). */
export function dueFollowUps(upTo: Date) {
  return db().activity.findMany({ where: { done: false, followUpDate: { lte: upTo } }, orderBy: { followUpDate: "asc" }, take: 50 });
}

// ─── Attachments ─────────────────────────────────────────────────────────────

export const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
const ALLOWED = /^(image\/(png|jpeg|webp|gif)|application\/pdf|application\/vnd\.openxmlformats-officedocument\.(spreadsheetml\.sheet|wordprocessingml\.document)|application\/vnd\.ms-excel|text\/csv)$/;

export function listAttachments(entityType: string, entityId: string) {
  return db().attachment.findMany({
    where: { entityType, entityId },
    orderBy: { createdAt: "desc" },
    select: { id: true, fileName: true, mimeType: true, size: true, uploadedBy: true, createdAt: true },
  });
}

export async function addAttachment(entityType: string, entityId: string, file: File, actor: Actor) {
  if (file.size > MAX_ATTACHMENT_BYTES) throw badRequest("Files can be at most 8 MB.");
  if (!ALLOWED.test(file.type)) throw badRequest("Attach images, PDF, Excel, Word or CSV files.");
  const data = new Uint8Array(await file.arrayBuffer());
  return db().attachment.create({
    data: { entityType, entityId, fileName: file.name.slice(0, 200), mimeType: file.type, size: file.size, data, uploadedBy: actor.name },
    select: { id: true, fileName: true },
  });
}

export async function getAttachment(id: string) {
  const file = await db().attachment.findUnique({ where: { id } });
  if (!file) throw notFound("Attachment");
  return file;
}

export function deleteAttachment(id: string) {
  return db().attachment.delete({ where: { id } });
}
