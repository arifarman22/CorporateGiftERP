import { closingSchema, getClosing, setClosing } from "@/features/finance/closing";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

export const GET = apiHandler("finance:view", async () => ok(await getClosing()));
export const PUT = apiHandler("finance:approve", async (request, _c, actor) => ok(await setClosing(await parseJson(request, closingSchema), actor)));
