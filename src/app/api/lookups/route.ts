import { lookups } from "@/features/masters/server";
import { apiHandler, ok } from "@/lib/api/handler";

/** Active customers, suppliers, products, warehouses and users for pickers. */
export const GET = apiHandler("authenticated", async () => ok(await lookups()));
