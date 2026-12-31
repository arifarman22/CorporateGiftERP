import { paySalaries, salaryPaymentSchema } from "@/features/finance/payroll";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

export const POST = apiHandler("finance:create", async (request, _c, actor) => ok(await paySalaries(await parseJson(request, salaryPaymentSchema), actor), 201));
