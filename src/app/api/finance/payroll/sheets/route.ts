import { createSalarySheet, salarySheetSchema } from "@/features/finance/payroll";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

export const POST = apiHandler("finance:create", async (request, _c, actor) => ok(await createSalarySheet(await parseJson(request, salarySheetSchema), actor), 201));
