import { lowMarginCount } from "@/lib/money";
import { ROLE_LABELS } from "@/lib/permissions";

/** Approvers from the first level to the last. A higher one may also act for the lower ones. */
export const APPROVER_ROLES = ["BUSINESS_MANAGER", "GENERAL_MANAGER", "OWNER"] as const;
export type ApproverRole = (typeof APPROVER_ROLES)[number];

/** 1 = Business Manager, 2 = General Manager, 3 = Owner, 0 = not an approver. */
export const approverRank = (role: string) => APPROVER_ROLES.indexOf(role as ApproverRole) + 1;

export interface ApprovalLimits {
  minMarginPct: number;
  /** null = this level is not used. */
  gmMarginPct: number | null;
  ownerMarginPct: number | null;
  /** Stages every quotation passes, whatever its margin (0–3). */
  quotationStages: number;
  /** 0 = this level is not used. */
  poApprovalLimit: number;
  poGmLimit: number;
  poOwnerLimit: number;
}

/** Levels the margin of a quotation needs: each one whose margin limit a line is below, after the discount. */
export function quotationLevels(limits: Pick<ApprovalLimits, "minMarginPct" | "gmMarginPct" | "ownerMarginPct">, items: Parameters<typeof lowMarginCount>[0], discount: unknown): ApproverRole[] {
  const pct = { BUSINESS_MANAGER: limits.minMarginPct, GENERAL_MANAGER: limits.gmMarginPct, OWNER: limits.ownerMarginPct };
  return APPROVER_ROLES.filter((role) => pct[role] !== null && lowMarginCount(items, discount, pct[role]!) > 0);
}

/** Stages a submitted quotation goes through: the fixed ones, and those its margin needs. */
export function submitLevels(limits: Pick<ApprovalLimits, "minMarginPct" | "gmMarginPct" | "ownerMarginPct" | "quotationStages">, items: Parameters<typeof lowMarginCount>[0], discount: unknown): ApproverRole[] {
  const byMargin = quotationLevels(limits, items, discount);
  return APPROVER_ROLES.filter((role, i) => i < limits.quotationStages || byMargin.includes(role));
}

/** Levels a purchase order needs: each one whose amount limit it is above. */
export function purchaseLevels(limits: ApprovalLimits, total: number): ApproverRole[] {
  const above = { BUSINESS_MANAGER: limits.poApprovalLimit, GENERAL_MANAGER: limits.poGmLimit, OWNER: limits.poOwnerLimit };
  return APPROVER_ROLES.filter((role) => above[role] > 0 && total > above[role]);
}

export interface ApprovalStepView {
  id: string;
  level: number;
  role: string;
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
export function approvalBlock(request: ApprovalView<{ role: string; status: string }>, actor: { id: string; role: string }): string | null {
  const step = request.steps.find((s) => s.status === "PENDING");
  if (request.status !== "PENDING" || !step) return "This is not waiting for approval.";
  if (approverRank(actor.role) < approverRank(step.role)) return `Waiting for the ${ROLE_LABELS[step.role as ApproverRole]} to approve.`;
  if (request.requestedById === actor.id && actor.role !== "OWNER") return "You asked for this approval, so someone else has to decide.";
  return null;
}
