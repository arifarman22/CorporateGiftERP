import { stockSummary } from "@/features/inventory/server";
import { apiHandler, ok } from "@/lib/api/handler";

export const GET = apiHandler("inventory:view", async () => ok(await stockSummary()));
