import type { Role } from "@/generated/prisma/client";
import { listReminders } from "@/features/gifts/server/reminders";
import type { Actor } from "@/lib/auth/actor";
import { can } from "@/lib/permissions";
import { db, type Tx } from "@/lib/prisma/client";
import { todayIso } from "@/lib/validation";

export type NotificationType = "APPROVAL_REQUEST" | "APPROVAL_RESULT" | "ASSIGNED" | "ORDER" | "PURCHASE" | "DELIVERY" | "PAYMENT" | "REMINDER";

export interface Notice {
  type: NotificationType;
  title: string;
  body?: string | null;
  href: string;
  /** The record it is about; lets an approval request be cleared once it is decided. */
  entityId?: string;
}

/**
 * Notifies the given people, each one once and never the person who did it. Written in the
 * caller's transaction, so nobody hears about something that was not saved.
 */
export async function notify(tx: Tx, actor: Actor, to: { users?: (string | null | undefined)[]; roles?: Role[] }, notice: Notice) {
  const named = (to.users ?? []).filter((id): id is string => !!id);
  if (named.length === 0 && !to.roles?.length) return;
  const people = await tx.user.findMany({ where: { isActive: true, id: { not: actor.id }, OR: [{ id: { in: named } }, { role: { in: to.roles ?? [] } }] }, select: { id: true } });
  if (people.length) await tx.notification.createMany({ data: people.map((p) => ({ ...notice, userId: p.id })) });
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const MANAGERS = ["OWNER", "GENERAL_MANAGER", "BUSINESS_MANAGER"];
const CHECK_EVERY = 10 * 60_000;
const lastCheck = new Map<string, number>();

/**
 * Once a day per person: what is due today or already late. Managers hear about everything,
 * accounts about bills and payments, everybody else about their own inquiries. There is no
 * background job; this runs when the person has the ERP open.
 */
export async function addDueNotices(actor: Actor) {
  if (!can(actor.role, "gifts:view")) return;
  if (Date.now() - (lastCheck.get(actor.id) ?? 0) < CHECK_EVERY) return;
  lastCheck.set(actor.id, Date.now());
  const accounts = actor.role === "ACCOUNTS_OFFICER";
  const due = await listReminders({ days: 0, ownerId: accounts || MANAGERS.includes(actor.role) ? undefined : actor.id });
  const groups = [
    ...(accounts
      ? []
      : [
          { key: "deliveries", rows: due.deliveries, title: (n: number) => plural(n, "delivery is due", "deliveries are due") },
          { key: "followUps", rows: due.followUps, title: (n: number) => plural(n, "follow-up is due", "follow-ups are due") },
          { key: "quotations", rows: due.quotations, title: (n: number) => plural(n, "quotation is due", "quotations are due") },
        ]),
    { key: "bills", rows: due.bills, title: (n: number) => plural(n, "bill is ready to submit", "bills are ready to submit") },
    { key: "payments", rows: due.payments, title: (n: number) => plural(n, "customer payment is due", "customer payments are due") },
  ].filter((g) => g.rows.length > 0);
  if (groups.length === 0) return;
  await db().notification.createMany({
    skipDuplicates: true,
    data: groups.map((g) => {
      const late = g.rows.filter((r) => (r.daysLate ?? 0) > 0).length;
      const names = g.rows.slice(0, 3).map((r) => `${r.no} (${r.customer})`).join(", ");
      return {
        userId: actor.id,
        type: "REMINDER",
        title: `${g.title(g.rows.length)}${late ? `, ${late} late` : ""}`,
        body: `${names}${g.rows.length > 3 ? ` and ${g.rows.length - 3} more` : ""}`,
        href: "/gifts/reminders",
        dedupeKey: `${g.key}:${todayIso()}`,
      };
    }),
  });
}

export async function listNotifications(actor: Actor, take: number) {
  try {
    await addDueNotices(actor);
  } catch (error) {
    // The other notifications must still show.
    lastCheck.delete(actor.id);
    console.error("[notifications] could not check due dates", error);
  }
  const [unread, items] = await Promise.all([
    db().notification.count({ where: { userId: actor.id, readAt: null } }),
    db().notification.findMany({ where: { userId: actor.id }, orderBy: { createdAt: "desc" }, take, select: { id: true, type: true, title: true, body: true, href: true, readAt: true, createdAt: true } }),
  ]);
  return { unread, items };
}

/** Marks one of the person's own notifications as read, or all of them. */
export function markRead(actor: Actor, id?: string) {
  return db().notification.updateMany({ where: { userId: actor.id, readAt: null, id }, data: { readAt: new Date() } });
}
