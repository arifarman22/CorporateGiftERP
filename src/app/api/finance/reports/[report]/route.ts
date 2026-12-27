import { orderResults } from "@/features/finance/order-results";
import { accountLedger, balanceSheet, cashFlow, payableAging, profitAndLoss, receivableAging, trialBalance } from "@/features/finance/server";
import { badRequest, notFound } from "@/lib/api/errors";
import { apiHandler, ok, parseId } from "@/lib/api/handler";
import { periodOf } from "@/lib/api/query";
import { businessOf, isBusiness } from "@/lib/business";

type Ctx = { params: Promise<{ report: string }> };

/**
 * GET /api/finance/reports/<report>?from=&to=
 * For the business picked in the navbar (or &business=); profit-loss always shows every business.
 * trial-balance, profit-loss, balance-sheet, cash-flow, receivables, payables,
 * ledger (&accountId=&partyId=); receivables also for one of our companies (&companyId=)
 */
export const GET = apiHandler("finance:view", async (request, { params }: Ctx) => {
  const url = new URL(request.url);
  const period = periodOf(url);
  const asked = url.searchParams.get("business");
  const business = isBusiness(asked) ? asked : businessOf(request);
  switch ((await params).report) {
    case "trial-balance":
      return ok(await trialBalance({ ...period, business }));
    case "profit-loss":
      return ok(await profitAndLoss(period));
    case "balance-sheet":
      return ok({ ...(await balanceSheet(period.to, business)), orders: await orderResults(period.to, business) });
    case "cash-flow":
      return ok(await cashFlow({ ...period, business }));
    case "receivables": {
      const companyId = url.searchParams.get("companyId");
      return ok(await receivableAging(period.to, business, companyId ? parseId(companyId, "Company") : undefined));
    }
    case "payables":
      return ok(await payableAging(period.to, business));
    case "ledger": {
      const accountId = url.searchParams.get("accountId");
      if (!accountId) throw badRequest("Choose an account.");
      return ok(await accountLedger(parseId(accountId, "Account"), { ...period, business }, url.searchParams.get("partyId") || undefined));
    }
    default:
      throw notFound("Report");
  }
});
