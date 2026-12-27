import { companyRecordSchema, createCompany, listCompanies } from "@/features/masters/companies";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

export const GET = apiHandler("masters:view", async () => ok(await listCompanies()));
export const POST = apiHandler("masters:create", async (request) => ok(await createCompany(await parseJson(request, companyRecordSchema)), 201));
