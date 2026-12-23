import { db } from "@/lib/prisma/client";
import { apiHandler, ok } from "@/lib/api/handler";
import { periodOf } from "@/lib/api/query";

/** Every quoted line in the period: customer, product, quantity, cost, price and margin. */
export const GET = apiHandler("profit:view", async (request) => {
  const url = new URL(request.url);
  const { from, to } = periodOf(url);
  const customerId = url.searchParams.get("customerId") || undefined;
  const rows = await db().giftQuotationItem.findMany({
    where: { quotation: { date: { gte: from, lte: to }, customerId, status: { not: "SUPERSEDED" } } },
    orderBy: { quotation: { date: "desc" } },
    take: 2000,
    select: {
      id: true,
      description: true,
      qty: true,
      unitCost: true,
      unitPrice: true,
      marginPct: true,
      markupPct: true,
      quotation: { select: { id: true, no: true, revision: true, date: true, status: true, customer: { select: { id: true, name: true } } } },
    },
  });
  return ok(rows);
});
