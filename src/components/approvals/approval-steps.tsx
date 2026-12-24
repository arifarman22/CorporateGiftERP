"use client";

import { Check, Clock, X } from "lucide-react";
import type { ApprovalView, ApproverRole } from "@/lib/approval-levels";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/format";
import { ROLE_LABELS } from "@/lib/permissions";

/** The approval levels of a document in order: who signed, who is next, who comes after. */
export function ApprovalSteps({ approval, className }: { approval: ApprovalView; className?: string }) {
  const current = approval.status === "PENDING" ? approval.steps.find((s) => s.status === "PENDING")?.id : undefined;
  return (
    <ol aria-label="Approval levels" className={cn("flex flex-wrap gap-2", className)}>
      {approval.steps.map((s) => {
        const state = s.status === "APPROVED" ? "Approved" : s.status === "REJECTED" ? "Rejected" : s.id === current ? "Waiting now" : approval.status === "PENDING" ? "Next" : "Not needed";
        const Icon = s.status === "APPROVED" ? Check : s.status === "REJECTED" ? X : Clock;
        const tone = s.status === "APPROVED" ? "border-success/40 bg-success/10 text-success" : s.status === "REJECTED" ? "border-danger/40 bg-danger/10 text-danger" : s.id === current ? "border-warning/40 bg-warning/10 text-warning" : "border-line text-ink-faint";
        return (
          <li key={s.id} className={cn("flex min-w-44 items-start gap-2 rounded border px-2.5 py-1.5 text-xs", tone)}>
            <Icon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span className="flex flex-col">
              <span className="font-semibold">
                {s.level}. {ROLE_LABELS[s.role as ApproverRole]}
              </span>
              <span>{s.decidedByName ? `${state} by ${s.decidedByName}` : state}</span>
              {s.decidedAt && <span className="text-ink-faint">{formatDateTime(s.decidedAt)}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
