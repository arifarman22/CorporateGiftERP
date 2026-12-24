import { saveTarget, targetReport, targetSchema } from "@/features/gifts/server/targets";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

/** Monthly targets with what was reached, and the condition of the business. */
export const GET = apiHandler("profit:view", async (_r, _c, actor) => ok(await targetReport(actor.role)));
/** PUT { month | null, orderValue, profit } or { month, remove: true } */
export const PUT = apiHandler("gifts:approve", async (request) => ok(await saveTarget(await parseJson(request, targetSchema))));
