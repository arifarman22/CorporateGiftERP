import { lowMarginCount } from "@/lib/money";
import { ROLE_LABELS, type RoleName } from "@/lib/permissions";

/** Managers from the lowest to the highest. A higher one may also sign a stage of a lower one. */
export const MANAGER_ROLES = ["BUSINESS_MANAGER", "GENERAL_MANAGER", "OWNER"] as const;

/** 1 = Business Manager, 2 = General Manager, 3 = Owner, 0 = not a manager. */
export const managerRank = (role: string) => (MANAGER_ROLES as readonly string[]).indexOf(role) + 1;

/** Who signs a stage: everyone with a role, or one person. */
export interface Signer {
  role: string | null;
  userId?: string | null;
  userName?: string | null;
  name?: string | null;
  /** The release by the person who made the document. */
  release?: boolean;
}

/** One approval stage as set up in Settings. */
export interface ApprovalStage {
  name: string | null;
  /** Exactly one of the two is set. */
  role: RoleName | null;
  userId: string | null;
  /** null = always; otherwise below this margin % (quotations) or above this amount (purchase orders). */
  limit: number | null;
}
/** A stage with the person's name and role filled in. */
export type StageView = ApprovalStage & { role: RoleName; userName: string | null };

export const signerLabel = (s: Signer) => (s.userId ? (s.userName ?? "a person") : ROLE_LABELS[s.role as RoleName]);
export const stageLabel = (s: Signer) => (s.name ? `${s.name} (${signerLabel(s)})` : signerLabel(s));

/** The owner signs every stage; a stage of a person only that person; a stage of a manager also the managers above. */
export function canSign(stage: Signer, actor: { id: string; role: string }): boolean {
  if (actor.role === "OWNER") return true;
  if (stage.userId) return stage.userId === actor.id;
  const rank = managerRank(stage.role ?? "");
  return stage.role === actor.role || (rank > 0 && managerRank(actor.role) > rank);
}

type Lines = Parameters<typeof lowMarginCount>[0];

/** Stages a quotation goes through with these prices, in the order of Settings. */
export const quotationStagesFor = <T extends ApprovalStage>(stages: readonly T[], items: Lines, discount: unknown): T[] => stages.filter((s) => s.limit === null || lowMarginCount(items, discount, s.limit) > 0);

/** Stages a purchase order of this amount goes through. */
export const purchaseStagesFor = <T extends ApprovalStage>(stages: readonly T[], total: number): T[] => stages.filter((s) => s.limit === null || total > s.limit);

export interface ApprovalStepView {
  id: string;
  level: number;
  name: string | null;
  role: string;
  userId: string | null;
  userName: string | null;
  release?: boolean;
  status: string;
  decidedByName: string | null;
  decidedAt: string | Date | null;
  reason: string | null;
}
export interface ApprovalView<Step = ApprovalStepView> {
  status: string;
  requestedById: string | null;
  steps: Step[];
}

/** Why this person cannot decide the waiting level, or null when they can. Used by the server and the buttons. */
export function approvalBlock(request: ApprovalView<Signer & { status: string }>, actor: { id: string; role: string }): string | null {
  const step = request.steps.find((s) => s.status === "PENDING");
  if (request.status !== "PENDING" || !step) return "This is not waiting for approval.";
  if (!canSign(step, actor)) return `Waiting for ${step.userId ? "" : "the "}${signerLabel(step)} to approve${step.name ? ` (${step.name})` : ""}.`;
  if (request.requestedById === actor.id && actor.role !== "OWNER" && !step.release) return "You asked for this approval, so someone else has to decide.";
  return null;
}
