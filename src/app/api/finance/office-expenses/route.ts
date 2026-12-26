import { createOfficeExpense, listOfficeExpenses, officeExpenseSchema } from "@/features/finance/office";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

export const GET = apiHandler("finance:view", async () => ok(await listOfficeExpenses()));
export const POST = apiHandler("finance:create", async (request, _c, actor) => ok(await createOfficeExpense(await parseJson(request, officeExpenseSchema), actor), 201));
