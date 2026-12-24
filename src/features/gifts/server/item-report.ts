import { num, round2 } from "@/lib/money";
import { db } from "@/lib/prisma/client";
import { soldItems } from "./orders";

export interface ItemReportFilter {
  from: Date;
  to: Date;
  customerId?: string;
  ownerId?: string;
}

/** Best items (sold on orders dated in the period) and lost items (inquiries of the period marked lost) with the reason. */
export async function itemReport(filter: ItemReportFilter) {
  const [best, inquiries] = await Promise.all([
    soldItems(filter),
    db().giftInquiry.findMany({
      where: { status: "LOST", date: { gte: filter.from, lte: filter.to }, customerId: filter.customerId, ownerId: filter.ownerId },
      orderBy: { date: "desc" },
      select: {
        id: true,
        no: true,
        date: true,
        ownerName: true,
        lostReason: true,
        customer: { select: { id: true, name: true } },
        items: { orderBy: { lineNo: "asc" }, select: { id: true, description: true, qty: true } },
        // The last offer the customer saw.
        quotations: { where: { status: { in: ["SENT", "REJECTED", "EXPIRED", "SUPERSEDED"] } }, orderBy: [{ createdAt: "desc" }], take: 1, select: { items: { select: { inquiryItemId: true, qty: true, unitPrice: true } } } },
      },
    }),
  ]);
  const lost = inquiries.flatMap(({ items, quotations, ...inquiry }) =>
    items.map((item) => {
      const quoted = quotations[0]?.items.find((q) => q.inquiryItemId === item.id);
      return {
        id: item.id,
        description: item.description,
        qty: num(item.qty),
        quotedPrice: quoted ? num(quoted.unitPrice) : null,
        quotedValue: quoted ? round2(num(quoted.qty) * num(quoted.unitPrice)) : null,
        reason: inquiry.lostReason,
        inquiry: { id: inquiry.id, no: inquiry.no, date: inquiry.date, owner: inquiry.ownerName },
        customer: inquiry.customer,
      };
    }),
  );
  return { best, lost };
}
