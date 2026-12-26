import { allTransactions } from "@/features/finance/money";
import { apiHandler, ok } from "@/lib/api/handler";
import { periodOf } from "@/lib/api/query";
import { businessOf } from "@/lib/business";

export const GET = apiHandler("finance:view", async (request) => ok(await allTransactions({ ...periodOf(new URL(request.url)), business: businessOf(request) })));
