import { openingSchema, setOpeningBalance } from "@/features/finance/money";
import { apiHandler, ok, parseJson } from "@/lib/api/handler";

/** Changes the starting balance of an account, so it is a manager's decision. */
export const POST = apiHandler("finance:approve", async (request, _c, actor) => ok(await setOpeningBalance(await parseJson(request, openingSchema), actor), 201));
