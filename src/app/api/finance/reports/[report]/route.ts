import { orderChoices, orderReport } from "@/features/gifts/server/order-report";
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
 * ledger (&accountId=&partyId=); all of them also for one of our companies (&companyId=, "none" =
 * what is common to all of them)
 * orders (the list to choose from) and order (&orderId=): one order from the inquiry to its closing
 */
export const GET = apiHandler("finance:view", async (request, { params }: Ctx, actor) => {
  const url = new URL(request.url);
  const period = periodOf(url);
  const asked = url.searchParams.get("business");
  const business = isBusiness(asked) ? asked : businessOf(request);
  const company = url.searchParams.get("companyId");
  const companyId = company === "none" ? null : company ? parseId(company, "Company") : undefined;
  switch ((await params).report) {
    case "trial-balance":
      return ok(await trialBalance({ ...period, business, companyId }));
    case "profit-loss":
      return ok(await profitAndLoss({ ...period, companyId }));
    case "balance-sheet":
      return ok({ ...(await balanceSheet(period.to, business, companyId)), orders: await orderResults(period.to, business, companyId) });
    case "cash-flow":
      return ok(await cashFlow({ ...period, business, companyId }));
    case "receivables":
      return ok(await receivableAging(period.to, business, companyId ?? undefined));
    case "payables":
      return ok(await payableAging(period.to, business, companyId));
    case "ledger": {
      const accountId = url.searchParams.get("accountId");
      if (!accountId) throw badRequest("Choose an account.");
      return ok(await accountLedger(parseId(accountId, "Account"), { ...period, business, companyId }, url.searchParams.get("partyId") || undefined));
    }
    case "orders":
      return ok(await orderChoices());
    case "order":
      return ok(await orderReport(parseId(url.searchParams.get("orderId") ?? "", "Order"), actor));
    default:
      throw notFound("Report");
  }
});
