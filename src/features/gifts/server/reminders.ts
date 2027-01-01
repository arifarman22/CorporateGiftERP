import { num, round2 } from "@/lib/money";
import { db } from "@/lib/prisma/client";
import { todayIso } from "@/lib/validation";

const DAY = 86_400_000;
/** An order without a delivery date is due this many days after the customer's PO. */
const NO_DATE_DAYS = 45;

export interface ReminderFilter {
  customerId?: string;
  /** Employee responsible for the inquiry or order. */
  ownerId?: string;
  /** How many days ahead to look. Everything missed is always included. */
  days: number;
}

export interface Reminder {
  id: string;
  kind: "INQUIRY" | "QUOTATION" | "ORDER" | "INVOICE" | "BILL";
  recordId: string;
  no: string;
  customer: string;
  owner: string | null;
  dueDate: Date | null;
  /** Days past the date (0 = today, negative = days to go). */
  daysLate: number | null;
  amount?: number;
  note?: string | null;
}

/**
 * Dates that need action (proposal, Corporate Gifts stage 3): follow-ups, quotations to give,
 * deliveries due, bills to submit and customer payments due or overdue.
 */
export async function listReminders({ customerId, ownerId, days }: ReminderFilter) {
  const today = new Date(`${todayIso()}T00:00:00Z`);
  const until = new Date(today.getTime() + days * DAY);
  const lateBy = (d: Date | null) => (d ? Math.round((today.getTime() - d.getTime()) / DAY) : null);
  const byOwner = ownerId ? { inquiry: { ownerId } } : {};
  const customer = { select: { name: true } } as const;
  const inquiry = { select: { ownerName: true } } as const;

  const [inquiries, notes, orders, invoices, unsubmitted] = await Promise.all([
    db().giftInquiry.findMany({
      where: { customerId, ownerId, OR: [{ status: { in: ["NEW", "SOURCING", "QUOTED"] }, followUpDate: { lte: until } }, { status: { in: ["NEW", "SOURCING"] }, dueDate: { lte: until } }] },
      select: { id: true, no: true, status: true, ownerName: true, followUpDate: true, dueDate: true, customer },
    }),
    db().activity.findMany({ where: { done: false, followUpDate: { lte: until }, entityType: { in: ["GIFT_INQUIRY", "GIFT_QUOTATION", "GIFT_ORDER"] } } }),
    db().giftOrder.findMany({
      where: { customerId, ownerId, status: { in: ["CONFIRMED", "IN_PROCUREMENT", "PARTIALLY_DELIVERED", "DELIVERED"] } },
      select: {
        id: true,
        no: true,
        status: true,
        customerPoNo: true,
        customerPoDate: true,
        date: true,
        deliveryDate: true,
        billSubmissionDate: true,
        customer,
        ownerName: true,
        items: { select: { qty: true, unitPrice: true, deliveryItems: { select: { qty: true, freeQty: true } }, invoiceItems: { where: { invoice: { status: { not: "CANCELLED" } } }, select: { qty: true } } } },
      },
    }),
    db().giftInvoice.findMany({
      where: { customerId, status: { in: ["UNPAID", "PARTIALLY_PAID"] }, dueDate: { lte: until }, ...(ownerId ? { order: { ownerId } } : {}) },
      select: { id: true, no: true, dueDate: true, total: true, customer, order: { select: { no: true, ownerName: true } }, allocations: { select: { amount: true } }, creditNotes: { select: { total: true } } },
    }),
    // Made, but the customer does not have the bill yet.
    db().giftInvoice.findMany({
      where: { customerId, status: { in: ["UNPAID", "PARTIALLY_PAID"] }, billSubmittedAt: null, ...(ownerId ? { order: { ownerId } } : {}) },
      select: { id: true, no: true, billNo: true, date: true, total: true, customer, order: { select: { no: true, customerPoNo: true, billSubmissionDate: true, ownerName: true } }, allocations: { select: { amount: true } }, creditNotes: { select: { total: true } } },
    }),
  ]);

  // The records the follow-up notes are written on.
  const idsOf = (type: string) => notes.filter((n) => n.entityType === type).map((n) => n.entityId);
  const [noteInquiries, noteQuotations, noteOrders] = await Promise.all([
    db().giftInquiry.findMany({ where: { id: { in: idsOf("GIFT_INQUIRY") }, customerId, ownerId }, select: { id: true, no: true, ownerName: true, customer } }),
    db().giftQuotation.findMany({ where: { id: { in: idsOf("GIFT_QUOTATION") }, customerId, ...byOwner }, select: { id: true, no: true, customer, inquiry } }),
    db().giftOrder.findMany({ where: { id: { in: idsOf("GIFT_ORDER") }, customerId, ownerId }, select: { id: true, no: true, customer, ownerName: true } }),
  ]);
  const records = new Map<string, Pick<Reminder, "kind" | "no" | "customer" | "owner">>([
    ...noteInquiries.map((r) => [r.id, { kind: "INQUIRY", no: r.no, customer: r.customer.name, owner: r.ownerName }] as const),
    ...noteQuotations.map((r) => [r.id, { kind: "QUOTATION", no: r.no, customer: r.customer.name, owner: r.inquiry.ownerName }] as const),
    ...noteOrders.map((r) => [r.id, { kind: "ORDER", no: r.no, customer: r.customer.name, owner: r.ownerName }] as const),
  ]);

  const fromInquiry = (i: (typeof inquiries)[number], dueDate: Date | null): Reminder => ({ id: i.id, kind: "INQUIRY", recordId: i.id, no: i.no, customer: i.customer.name, owner: i.ownerName, dueDate, daysLate: lateBy(dueDate) });
  const fromOrder = (o: (typeof orders)[number], dueDate: Date | null): Reminder => ({ id: o.id, kind: "ORDER", recordId: o.id, no: o.no, customer: o.customer.name, owner: o.ownerName, dueDate, daysLate: lateBy(dueDate), note: o.customerPoNo ? `PO ${o.customerPoNo}` : null });
  const soon = (d: Date | null) => d !== null && d <= until;
  // Oldest date first; records without a date last.
  const sorted = (rows: Reminder[]) => rows.sort((a, b) => (a.dueDate?.getTime() ?? Infinity) - (b.dueDate?.getTime() ?? Infinity));
  const openOf = (i: { total: unknown; allocations: { amount: unknown }[]; creditNotes: { total: unknown }[] }) => round2(num(i.total) - i.allocations.reduce((t, a) => t + num(a.amount), 0) - i.creditNotes.reduce((t, c) => t + num(c.total), 0));
  const sumQty = (rows: { qty: unknown }[]) => rows.reduce((t, r) => t + num(r.qty), 0);

  return {
    followUps: sorted([
      ...inquiries.filter((i) => soon(i.followUpDate)).map((i) => fromInquiry(i, i.followUpDate)),
      ...notes.flatMap((n): Reminder[] => {
        const record = records.get(n.entityId);
        return record ? [{ ...record, id: n.id, recordId: n.entityId, dueDate: n.followUpDate, daysLate: lateBy(n.followUpDate), note: n.note }] : [];
      }),
    ]),
    quotations: sorted(inquiries.filter((i) => i.status !== "QUOTED" && soon(i.dueDate)).map((i) => fromInquiry(i, i.dueDate))),
    deliveries: sorted(
      orders.flatMap((o) => {
        const due = o.deliveryDate ?? new Date((o.customerPoDate ?? o.date).getTime() + NO_DATE_DAYS * DAY);
        if (o.status === "DELIVERED" || !soon(due)) return [];
        const row = fromOrder(o, due);
        return [o.deliveryDate ? row : { ...row, note: [row.note, `no delivery date set, ${NO_DATE_DAYS} days after the PO`].filter(Boolean).join(" · ") }];
      }),
    ),
    // An invoice whose bill the customer does not have, or an order that is not fully billed although
    // the submission date has come, or goods were delivered with no date agreed.
    bills: sorted([
      ...unsubmitted.flatMap((i): Reminder[] => {
        const due = i.order.billSubmissionDate && i.order.billSubmissionDate > i.date ? i.order.billSubmissionDate : i.date;
        if (!soon(due)) return [];
        const note = [`Submit the bill of ${i.no}`, `order ${i.order.no}`, i.order.customerPoNo && `PO ${i.order.customerPoNo}`].filter(Boolean).join(" · ");
        return [{ id: i.id, kind: "BILL", recordId: i.id, no: i.billNo ?? i.no, customer: i.customer.name, owner: i.order.ownerName, dueDate: due, daysLate: lateBy(due), amount: openOf(i), note }];
      }),
      ...orders.flatMap((o) => {
        const open = o.items.map((i) => ({ price: num(i.unitPrice), delivered: sumQty(i.deliveryItems) - i.deliveryItems.reduce((t, d) => t + num(d.freeQty), 0), billed: sumQty(i.invoiceItems), ordered: num(i.qty) }));
        const unbilled = open.some((i) => i.billed + 1e-9 < i.ordered);
        const deliveredValue = round2(open.reduce((t, i) => t + Math.max(0, i.delivered - i.billed) * i.price, 0));
        if (!unbilled || !(o.billSubmissionDate ? soon(o.billSubmissionDate) : deliveredValue > 0)) return [];
        return [{ ...fromOrder(o, o.billSubmissionDate), amount: deliveredValue }];
      }),
    ]),
    payments: sorted(
      invoices.map((i) => ({
        id: i.id,
        kind: "INVOICE",
        recordId: i.id,
        no: i.no,
        customer: i.customer.name,
        owner: i.order.ownerName,
        dueDate: i.dueDate,
        daysLate: lateBy(i.dueDate),
        amount: openOf(i),
        note: `Order ${i.order.no}`,
      })),
    ),
  };
}
