import type { Actor } from "@/lib/auth/actor";
import type { Tx } from "@/lib/prisma/client";

/** Records an approval decision with its reason (blueprint §07). */
export function recordApproval(
  tx: Tx,
  actor: Actor,
  event: { entityType: string; entityId: string; action: string; decision: "APPROVED" | "REJECTED" | "REQUESTED" | "DONE"; reason?: string | null },
) {
  return tx.approvalEvent.create({ data: { ...event, reason: event.reason ?? null, userId: actor.id, userName: actor.name } });
}
