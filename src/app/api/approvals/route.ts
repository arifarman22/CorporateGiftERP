import { listApprovals } from "@/features/approvals/server";
import { apiHandler, ok } from "@/lib/api/handler";

export const GET = apiHandler("authenticated", async (_r, _c, actor) => ok(await listApprovals(actor)));
