import { createCustomer, listCustomers, customerSchema } from "@/features/masters/server";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

export const GET = apiHandler("masters:view", async () => ok(await listCustomers()));
export const POST = apiHandler("masters:create", async (request) => ok(await createCustomer(await parseJson(request, customerSchema)), 201));
