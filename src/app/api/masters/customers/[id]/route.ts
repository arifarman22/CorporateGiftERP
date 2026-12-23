import { getCustomer, updateCustomer, customerSchema } from "@/features/masters/server";
import { apiHandler, ok, parseId, parseJson } from "@/lib/api/handler";

type Ctx = { params: Promise<{ id: string }> };

export const GET = apiHandler("masters:view", async (_r, { params }: Ctx) => ok(await getCustomer(parseId((await params).id, "Customer"))));
export const PUT = apiHandler("masters:edit", async (request, { params }: Ctx) => ok(await updateCustomer(parseId((await params).id, "Customer"), await parseJson(request, customerSchema))));
