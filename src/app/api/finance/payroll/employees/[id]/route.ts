import { employeeSchema, updateEmployee } from "@/features/finance/payroll";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

export const PUT = apiHandler("finance:create", async (request, { params }: Ctx) => ok(await updateEmployee(parseId((await params).id, "Employee"), await parseJson(request, employeeSchema))));
