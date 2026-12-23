import { listQuotations } from "@/features/gifts/server/quotations";
import { apiHandler, ok } from "@/lib/api/handler";

export const GET = apiHandler("gifts:view", async () => ok(await listQuotations()));
