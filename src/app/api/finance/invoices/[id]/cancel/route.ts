import { z } from "zod";
import { cancelInvoice } from "@/features/finance/server";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

/** Invoice cancellation is an approval right (proposal §6). */
export const POST = apiHandler("finance:approve", async (request, { params }: Ctx, actor) => {
  const { reason } = await parseJson(request, z.object({ reason: z.string().trim().min(1, "Give the reason") }));
  return ok(await cancelInvoice(parseId((await params).id, "Invoice"), reason, actor));
});
