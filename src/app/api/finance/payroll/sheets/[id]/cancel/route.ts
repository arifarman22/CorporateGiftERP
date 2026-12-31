import { cancelSalarySheet } from "@/features/finance/payroll";
import { reasonSchema } from "@/features/gifts/server/orders";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

export const POST = apiHandler("finance:approve", async (request, { params }: Ctx, actor) => ok(await cancelSalarySheet(parseId((await params).id, "Salary sheet"), (await parseJson(request, reasonSchema)).reason, actor)));
