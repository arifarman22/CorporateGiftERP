import { createEmployee, employeeSchema } from "@/features/finance/payroll";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

export const POST = apiHandler("finance:create", async (request) => ok(await createEmployee(await parseJson(request, employeeSchema)), 201));
