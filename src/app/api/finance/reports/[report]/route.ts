import { accountLedger, balanceSheet, cashFlow, payableAging, profitAndLoss, receivableAging, trialBalance } from "@/features/finance/server";
import type { Business } from "@/generated/prisma/client";
import { badRequest, notFound } from "@/lib/api/errors";
import { apiHandler, ok, parseId } from "@/lib/api/handler";
import { periodOf } from "@/lib/api/query";

type Ctx = { params: Promise<{ report: string }> };

/**
 * GET /api/finance/reports/<report>?from=&to=
 * trial-balance (&business=), profit-loss, balance-sheet, cash-flow, receivables, payables,
 * ledger (&accountId=&partyId=)
 */
export const GET = apiHandler("finance:view", async (request, { params }: Ctx) => {
  const url = new URL(request.url);
  const period = periodOf(url);
  const business = (url.searchParams.get("business") || undefined) as Business | undefined;
  switch ((await params).report) {
    case "trial-balance":
      return ok(await trialBalance({ ...period, business }));
    case "profit-loss":
      return ok(await profitAndLoss(period));
    case "balance-sheet":
      return ok(await balanceSheet(period.to));
    case "cash-flow":
      return ok(await cashFlow(period));
    case "receivables":
      return ok(await receivableAging(period.to));
    case "payables":
      return ok(await payableAging(period.to));
    case "ledger": {
      const accountId = url.searchParams.get("accountId");
      if (!accountId) throw badRequest("Choose an account.");
      return ok(await accountLedger(parseId(accountId, "Account"), period, url.searchParams.get("partyId") || undefined));
    }
    default:
      throw notFound("Report");
  }
});
