import { listTaxKept } from "@/features/finance/server";
import { apiHandler, ok } from "@/lib/api/handler";

export const GET = apiHandler("finance:view", async () => ok(await listTaxKept()));
