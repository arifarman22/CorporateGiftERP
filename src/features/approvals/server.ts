import { notify } from "@/features/notifications/server";
import { AppError, badRequest } from "@/lib/api/errors";
import { approvalBlock, type ApprovalStage, canSign, MANAGER_ROLES, managerRank, type Signer, stageLabel, type StageView } from "@/lib/approval-levels";
import { recordApproval } from "@/lib/approvals";
import type { Actor } from "@/lib/auth/actor";
import type { RoleName } from "@/lib/permissions";
import { db, type Tx } from "@/lib/prisma/client";

export type ApprovalEntity = "GIFT_QUOTATION" | "PURCHASE_ORDER" | "SUPPLIER_PAYMENT" | "CUSTOMER_RECEIPT";
/** The first stage of a purchase order: whoever gives it lets it go. */
export type ReleaseStage = StageView & { release?: boolean };
interface Subject {
  entityType: ApprovalEntity;
  entityId: string;
}

const LABEL: Record<ApprovalEntity, string> = { GIFT_QUOTATION: "Quotation", PURCHASE_ORDER: "Purchase order", SUPPLIER_PAYMENT: "Change of payment", CUSTOMER_RECEIPT: "Change of receipt" };
const PATH: Record<ApprovalEntity, string> = { GIFT_QUOTATION: "/gifts/quotations", PURCHASE_ORDER: "/purchase/orders", SUPPLIER_PAYMENT: "/purchase/payments", CUSTOMER_RECEIPT: "/finance/receipts" };
const hrefOf = (s: Subject) => `${PATH[s.entityType]}/${s.entityId}`;
const include = { steps: { orderBy: { level: "asc" as const } } };

/** The stages of Settings with the names and roles of the people in them. The owner signs for someone who left. */
export async function resolveStages(stages: ApprovalStage[], tx?: Tx): Promise<StageView[]> {
  const ids = stages.flatMap((s) => s.userId ?? []);
  const people = ids.length ? await (tx ?? db()).user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, role: true } }) : [];
  return stages.map((s) => {
    const person = people.find((p) => p.id === s.userId);
    return { ...s, role: s.role ?? person?.role ?? "OWNER", userName: person?.name ?? null };
  });
}

/** Refuses prices that would need the signature of someone else as a quotation. */
export async function assertMaySign(tx: Tx, stages: ApprovalStage[], actor: Actor, message: (who: string) => string) {
  const missing = (await resolveStages(stages, tx)).filter((s) => !canSign(s, actor)).at(-1);
  if (missing) throw badRequest(message(stageLabel(missing)));
}

/** Tells the people of a stage; when nobody (else) can be asked, the next higher manager. */
async function askLevel(tx: Tx, actor: Actor, request: { entityType: string; entityId: string; docNo: string; party: string | null; reason: string | null; requestedById: string | null; requestedByName: string }, stage: Signer) {
  const people = (
    await tx.user.findMany({
      where: { isActive: true, role: { in: [...MANAGER_ROLES, stage.role as RoleName] }, id: { notIn: [actor.id, request.requestedById ?? ""] } },
      select: { id: true, role: true },
    })
  ).filter((p) => canSign(stage, p));
  const order = (p: { id: string; role: string }) => ((stage.userId ? p.id === stage.userId : p.role === stage.role) ? 0 : managerRank(p.role));
  const first = Math.min(...people.map(order));
  await notify(tx, actor, { users: people.filter((p) => order(p) === first).map((p) => p.id) }, {
    type: "APPROVAL_REQUEST",
    title: `${LABEL[request.entityType as ApprovalEntity]} ${request.docNo} needs your approval`,
    body: [request.party, request.reason, `Requested by ${request.requestedByName}`].filter(Boolean).join(" · "),
    href: hrefOf(request as Subject),
    entityId: request.entityId,
  });
}

/** The "needs your approval" notices of a record are done with. */
const clearNotices = (tx: Tx, entityId: string) => tx.notification.updateMany({ where: { type: "APPROVAL_REQUEST", entityId, readAt: null }, data: { readAt: new Date() } });

/** Opens the approval chain of a document and asks its first stage. */
export async function openApproval(tx: Tx, actor: Actor, input: Subject & { docNo: string; party: string | null; reason: string; action: string; levels: ReleaseStage[] }) {
  const { levels, action, ...data } = input;
  const request = await tx.approvalRequest.create({
    data: { ...data, requestedById: actor.id, requestedByName: actor.name, steps: { create: levels.map(({ name, role, userId, userName, release }, i) => ({ level: i + 1, name, role, userId, userName, release })) } },
  });
  await recordApproval(tx, actor, { entityType: input.entityType, entityId: input.entityId, action, decision: "REQUESTED", reason: `${input.reason}. Approval: ${levels.map(stageLabel).join(" → ")}` });
  // Their own release needs no message to themselves.
  if (levels[0].userId !== actor.id) await askLevel(tx, actor, request, levels[0]);
}

/**
 * One decision on a waiting document. Approving signs the current stage and the stages right
 * after it that this person may sign too; a rejection ends the chain. Returns what the document is now.
 */
export async function decideApproval(tx: Tx, actor: Actor, subject: Subject, input: { approve: boolean; reason: string | null; action: string }): Promise<"APPROVED" | "REJECTED" | "PENDING"> {
  // Lock the request, so two people deciding at once are handled one after the other.
  await tx.$queryRaw`SELECT "id" FROM "ApprovalRequest" WHERE "entityId" = ${subject.entityId} AND "status" = 'PENDING' FOR UPDATE`;
  const request = await tx.approvalRequest.findFirst({ where: { ...subject, status: "PENDING" }, include });
  const decision = input.approve ? ("APPROVED" as const) : ("REJECTED" as const);
  const { action, reason } = input;
  if (!request) {
    // Submitted before approval levels existed: one decision by a manager, as it was then.
    if (!managerRank(actor.role)) throw new AppError(403, "FORBIDDEN", "Only a manager can decide this.");
    await recordApproval(tx, actor, { ...subject, action, decision, reason });
    return decision;
  }
  const waiting = request.steps.filter((s) => s.status === "PENDING");
  const blocked = approvalBlock(request, actor);
  if (blocked) throw badRequest(blocked);

  const other = waiting.findIndex((s) => !canSign(s, actor));
  // A release is a step of its own: it never signs the stages after it.
  const signed = input.approve && !waiting[0].release ? waiting.slice(0, other < 0 ? undefined : other) : [waiting[0]];
  const now = new Date();
  await tx.approvalStep.updateMany({ where: { id: { in: signed.map((s) => s.id) } }, data: { status: decision, decidedById: actor.id, decidedByName: actor.name, decidedAt: now, reason } });
  const levels = signed.length > 1 ? `stages ${signed[0].level}–${signed.at(-1)!.level}` : `stage ${signed[0].level}`;
  await recordApproval(tx, actor, { ...subject, action: `${action}, ${levels} of ${request.steps.length}`, decision, reason });
  await clearNotices(tx, subject.entityId);

  const next = input.approve ? waiting[signed.length] : undefined;
  if (next) {
    await askLevel(tx, actor, request, next);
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
  // Others than managers see their own requests and those with a stage for them.
  const scope = managerRank(actor.role) ? {} : { OR: [{ requestedById: actor.id }, { steps: { some: { OR: [{ userId: actor.id }, { userId: null, role: actor.role as RoleName }] } } }] };
  const [open, closed] = await Promise.all([
    db().approvalRequest.findMany({ where: { ...scope, status: "PENDING" }, orderBy: { createdAt: "asc" }, include }),
    db().approvalRequest.findMany({ where: { ...scope, status: { in: ["APPROVED", "REJECTED"] } }, orderBy: { closedAt: "desc" }, take: 20, include }),
  ]);
  const row = (r: (typeof open)[number]) => ({ ...r, label: LABEL[r.entityType as ApprovalEntity], href: hrefOf(r as Subject) });
  const mine = (r: (typeof open)[number]) => approvalBlock(r, actor) === null;
  return { waiting: open.filter(mine).map(row), others: open.filter((r) => !mine(r)).map(row), decided: closed.map(row) };
}
