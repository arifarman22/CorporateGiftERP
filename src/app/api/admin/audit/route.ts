import { db } from "@/lib/prisma/client";
import { apiHandler, ok } from "@/lib/api/handler";
import { periodOf } from "@/lib/api/query";

/** Audit trail (changes, sign-ins) and approval decisions in a period. */
export const GET = apiHandler("admin:view", async (request) => {
  const { from, to } = periodOf(new URL(request.url));
  const until = new Date(to.getTime() + 86_400_000);
  const [audit, approvals] = await Promise.all([
    db().auditLog.findMany({ where: { at: { gte: from, lt: until } }, orderBy: { at: "desc" }, take: 2000 }),
    db().approvalEvent.findMany({ where: { at: { gte: from, lt: until } }, orderBy: { at: "desc" }, take: 1000 }),
  ]);
  return ok({ audit, approvals });
});
