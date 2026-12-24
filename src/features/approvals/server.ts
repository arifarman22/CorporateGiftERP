import { notify } from "@/features/notifications/server";
import { badRequest } from "@/lib/api/errors";
import { APPROVER_ROLES, approvalBlock, approverRank, type ApproverRole } from "@/lib/approval-levels";
import { recordApproval } from "@/lib/approvals";
import type { Actor } from "@/lib/auth/actor";
import { ROLE_LABELS } from "@/lib/permissions";
import { db, type Tx } from "@/lib/prisma/client";

export type ApprovalEntity = "GIFT_QUOTATION" | "PURCHASE_ORDER";
interface Subject {
  entityType: ApprovalEntity;
  entityId: string;
}

const LABEL: Record<ApprovalEntity, string> = { GIFT_QUOTATION: "Quotation", PURCHASE_ORDER: "Purchase order" };
const PATH: Record<ApprovalEntity, string> = { GIFT_QUOTATION: "/gifts/quotations", PURCHASE_ORDER: "/purchase/orders" };
const hrefOf = (s: Subject) => `${PATH[s.entityType]}/${s.entityId}`;
const include = { steps: { orderBy: { level: "asc" as const } } };

/** Tells the people of a level; when nobody (else) holds that role, the next level that has someone. */
async function askLevel(tx: Tx, actor: Actor, request: { entityType: string; entityId: string; docNo: string; party: string | null; reason: string | null; requestedById: string | null; requestedByName: string }, role: ApproverRole) {
  const people = await tx.user.findMany({
    where: { isActive: true, role: { in: APPROVER_ROLES.slice(approverRank(role) - 1) }, id: { notIn: [actor.id, request.requestedById ?? ""] } },
    select: { id: true, role: true },
  });
  const lowest = Math.min(...people.map((p) => approverRank(p.role)));
  await notify(tx, actor, { users: people.filter((p) => approverRank(p.role) === lowest).map((p) => p.id) }, {
    type: "APPROVAL_REQUEST",
    title: `${LABEL[request.entityType as ApprovalEntity]} ${request.docNo} needs your approval`,
    body: [request.party, request.reason, `Requested by ${request.requestedByName}`].filter(Boolean).join(" · "),
    href: hrefOf(request as Subject),
    entityId: request.entityId,
  });
}

/** The "needs your approval" notices of a record are done with. */
const clearNotices = (tx: Tx, entityId: string) => tx.notification.updateMany({ where: { type: "APPROVAL_REQUEST", entityId, readAt: null }, data: { readAt: new Date() } });

/** Opens the approval chain of a document and asks its first level. */
export async function openApproval(tx: Tx, actor: Actor, input: Subject & { docNo: string; party: string | null; reason: string; action: string; levels: ApproverRole[] }) {
  const { levels, action, ...data } = input;
  const request = await tx.approvalRequest.create({
    data: { ...data, requestedById: actor.id, requestedByName: actor.name, steps: { create: levels.map((role, i) => ({ level: i + 1, role })) } },
  });
  await recordApproval(tx, actor, { entityType: input.entityType, entityId: input.entityId, action, decision: "REQUESTED", reason: `${input.reason}. Approval: ${levels.map((r) => ROLE_LABELS[r]).join(" → ")}` });
  await askLevel(tx, actor, request, levels[0]);
}

/**
 * One decision on a waiting document. Approving signs the current level and every further level
 * up to the approver's own; a rejection ends the chain. Returns what the document is now.
 */
export async function decideApproval(tx: Tx, actor: Actor, subject: Subject, input: { approve: boolean; reason: string | null; action: string }): Promise<"APPROVED" | "REJECTED" | "PENDING"> {
  // Lock the request, so two people deciding at once are handled one after the other.
  await tx.$queryRaw`SELECT "id" FROM "ApprovalRequest" WHERE "entityId" = ${subject.entityId} AND "status" = 'PENDING' FOR UPDATE`;
  const request = await tx.approvalRequest.findFirst({ where: { ...subject, status: "PENDING" }, include });
  const decision = input.approve ? ("APPROVED" as const) : ("REJECTED" as const);
  const { action, reason } = input;
  if (!request) {
    // Submitted before approval levels existed: one decision, as it was then.
    await recordApproval(tx, actor, { ...subject, action, decision, reason });
    return decision;
  }
  const waiting = request.steps.filter((s) => s.status === "PENDING");
  const blocked = approvalBlock(request, actor);
  if (blocked) throw badRequest(blocked);

  const signed = input.approve ? waiting.filter((s) => approverRank(s.role) <= approverRank(actor.role)) : [waiting[0]];
  const now = new Date();
  await tx.approvalStep.updateMany({ where: { id: { in: signed.map((s) => s.id) } }, data: { status: decision, decidedById: actor.id, decidedByName: actor.name, decidedAt: now, reason } });
  const levels = signed.length > 1 ? `levels ${signed[0].level}–${signed.at(-1)!.level}` : `level ${signed[0].level}`;
  await recordApproval(tx, actor, { ...subject, action: `${action}, ${levels} of ${request.steps.length}`, decision, reason });
  await clearNotices(tx, subject.entityId);

  const next = input.approve ? waiting[signed.length] : undefined;
  if (next) {
    await askLevel(tx, actor, request, next.role as ApproverRole);
    return "PENDING";
  }
  await tx.approvalRequest.update({ where: { id: request.id }, data: { status: decision, closedAt: now } });
  await notify(tx, actor, { users: [request.requestedById] }, {
    type: "APPROVAL_RESULT",
    title: `${LABEL[request.entityType as ApprovalEntity]} ${request.docNo} was ${input.approve ? "approved" : "rejected"}`,
    body: [`By ${actor.name}`, reason].filter(Boolean).join(" · "),
    href: hrefOf(subject),
    entityId: subject.entityId,
  });
  return decision;
}

/** The document was cancelled or replaced while it was waiting. */
export async function cancelApproval(tx: Tx, subject: Subject) {
  const { count } = await tx.approvalRequest.updateMany({ where: { ...subject, status: "PENDING" }, data: { status: "CANCELLED", closedAt: new Date() } });
  if (count) await clearNotices(tx, subject.entityId);
}

/** The latest approval chain of a document, for its page. */
export const approvalOf = (subject: Subject) => db().approvalRequest.findFirst({ where: subject, orderBy: { createdAt: "desc" }, include });

/** Approvals page: what waits for this person, what waits for others, and the latest decisions. */
export async function listApprovals(actor: Actor) {
  // People who do not approve see only their own requests.
  const scope = approverRank(actor.role) ? {} : { requestedById: actor.id };
  const [open, closed] = await Promise.all([
    db().approvalRequest.findMany({ where: { ...scope, status: "PENDING" }, orderBy: { createdAt: "asc" }, include }),
    db().approvalRequest.findMany({ where: { ...scope, status: { in: ["APPROVED", "REJECTED"] } }, orderBy: { closedAt: "desc" }, take: 20, include }),
  ]);
  const row = (r: (typeof open)[number]) => ({ ...r, label: LABEL[r.entityType as ApprovalEntity], href: hrefOf(r as Subject) });
  const mine = (r: (typeof open)[number]) => approvalBlock(r, actor) === null;
  return { waiting: open.filter(mine).map(row), others: open.filter((r) => !mine(r)).map(row), decided: closed.map(row) };
}
