import { payrollOverview } from "@/features/finance/payroll";
import { apiHandler, ok } from "@/lib/api/handler";

/** What everyone earns: only for those who make the salaries, not for all who may see the accounts. */
export const GET = apiHandler("finance:create", async () => ok(await payrollOverview()));
