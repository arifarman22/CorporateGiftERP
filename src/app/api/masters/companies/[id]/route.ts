import { companyRecordSchema, updateCompany } from "@/features/masters/companies";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

export const PUT = apiHandler("masters:edit", async (request, { params }: Ctx) => ok(await updateCompany(parseId((await params).id, "Company"), await parseJson(request, companyRecordSchema))));
