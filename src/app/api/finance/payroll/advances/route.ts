import { giveAdvance, salaryAdvanceSchema } from "@/features/finance/payroll";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

export const POST = apiHandler("finance:create", async (request, _c, actor) => ok(await giveAdvance(await parseJson(request, salaryAdvanceSchema), actor), 201));
