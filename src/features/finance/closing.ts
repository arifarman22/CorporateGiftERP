import { z } from "zod";
import { getBooks } from "@/lib/books";
import { badRequest } from "@/lib/api/errors";
import { recordApproval } from "@/lib/approvals";
import type { Actor } from "@/lib/auth/actor";
import { db, transaction } from "@/lib/prisma/client";
import { requiredText, todayIso } from "@/lib/validation";

/** Closing the books: nothing can be posted, changed or taken back on or before the date. */

export const closingSchema = z.object({
  /** "" = everything is open. */
  closedTo: z.union([z.literal(""), z.iso.date("Enter a valid date")]),
  reason: requiredText("Reason"),
});

export async function getClosing() {
  const [books, history] = await Promise.all([getBooks(db()), db().approvalEvent.findMany({ where: { entityType: "BOOKS" }, orderBy: { at: "desc" }, take: 50 })]);
  return { ...books, history };
}

export async function setClosing(input: z.infer<typeof closingSchema>, actor: Actor) {
  const closedTo = input.closedTo || null;
  if (closedTo && closedTo >= todayIso()) throw badRequest("Only days before today can be closed.");
  return transaction(async (tx) => {
    const before = await getBooks(tx);
    if (before.closedTo === closedTo) throw badRequest("The books are already closed up to this date.");
    const reopened = !closedTo || (before.closedTo !== null && closedTo < before.closedTo);
    await tx.setting.upsert({ where: { key: "books" }, create: { key: "books", value: { closedTo } }, update: { value: { closedTo } } });
    await recordApproval(tx, actor, { entityType: "BOOKS", entityId: "books", action: closedTo ? `${reopened ? "Reopened: closed" : "Closed"} up to ${closedTo}` : "Reopened completely", decision: "DONE", reason: input.reason });
    return { closedTo };
  });
}
