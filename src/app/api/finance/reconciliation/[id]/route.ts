import { undoReconciliation } from "@/features/finance/reconciliation";
import { apiHandler, ok, parseId } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

export const DELETE = apiHandler("finance:approve", async (_r, { params }: Ctx) => ok(await undoReconciliation(parseId((await params).id, "Statement"))));
