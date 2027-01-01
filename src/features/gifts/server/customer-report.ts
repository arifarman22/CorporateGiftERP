import { listOrders } from "@/features/gifts/server/orders";
import { quotationTotals } from "@/features/gifts/server/quotations";
import type { Actor } from "@/lib/auth/actor";
import { notFound } from "@/lib/api/errors";
import { LIVE_REFUNDS, unusedOf } from "@/features/finance/server";
import { num, round2 } from "@/lib/money";
import { poTotals } from "@/lib/po-total";
import { can } from "@/lib/permissions";
import { db } from "@/lib/prisma/client";
import { forOrderViewer } from "@/lib/redact";

/** Everything the company did with one customer, as far as the reader may see each kind of record. */
export async function customerReport(customerId: string, actor: Actor) {
  const customer = await db().customer.findUnique({ where: { id: customerId }, select: { id: true, code: true, name: true, phone: true, email: true, billingAddress: true, contactPerson: true, creditDays: true } });
  if (!customer) throw notFound("Customer");
  const [finance, purchase] = [can(actor.role, "finance:view"), can(actor.role, "purchase:view")];
  const byDate = { orderBy: { date: "desc" as const } };
  const [inquiries, quotations, orders, purchases, deliveries, invoices, receipts, creditNotes] = await Promise.all([
    db().giftInquiry.findMany({ where: { customerId }, ...byDate, select: { id: true, no: true, date: true, status: true, ownerName: true, items: { select: { description: true, qty: true } } } }),
    db().giftQuotation.findMany({ where: { customerId, status: { not: "SUPERSEDED" } }, ...byDate, include: { items: { select: { qty: true, unitPrice: true, unitCost: true } } } }),
    listOrders().then((all) => all.filter((o) => o.customer.id === customerId)),
    purchase ? db().purchaseOrder.findMany({ where: { giftOrder: { customerId } }, ...byDate, select: { id: true, no: true, date: true, status: true, supplier: { select: { name: true } }, giftOrder: { select: { no: true } }, vatPct: true, discount: true, transportCharge: true, items: { select: { qty: true, unitCost: true } }, payments: { select: { amount: true } } } }) : null,
    db().giftDelivery.findMany({ where: { order: { customerId } }, ...byDate, select: { id: true, no: true, date: true, receivedBy: true, order: { select: { no: true } }, items: { select: { qty: true } } } }),
    finance ? db().giftInvoice.findMany({ where: { customerId }, ...byDate, select: { id: true, no: true, date: true, dueDate: true, status: true, total: true, order: { select: { no: true } }, allocations: { select: { amount: true } }, creditNotes: { select: { total: true } } } }) : null,
    finance ? db().customerReceipt.findMany({ where: { customerId }, ...byDate, select: { id: true, no: true, date: true, method: true, reference: true, amount: true, account: { select: { name: true } }, allocations: { select: { amount: true } }, refunds: LIVE_REFUNDS } }) : null,
    finance ? db().giftCreditNote.findMany({ where: { customerId }, ...byDate, select: { id: true, no: true, date: true, reason: true, total: true, invoice: { select: { no: true } } } }) : null,
  ]);
  const total = (rows: { amount?: unknown; total?: unknown }[]) => round2(rows.reduce((t, r) => t + num(r.amount ?? r.total), 0));
  const billed = invoices?.map(({ allocations, creditNotes: notes, ...i }) => {
    const paid = total(allocations);
    const credited = total(notes);
    return { ...i, total: num(i.total), paid, credited, due: i.status === "CANCELLED" ? 0 : round2(num(i.total) - paid - credited) };
  });
  const received = receipts?.map(({ allocations, refunds, ...r }) => ({ ...r, amount: num(r.amount), advance: unusedOf({ ...r, allocations, refunds }) }));
  const live = orders.filter((o) => o.status !== "CANCELLED");
  const profit = can(actor.role, "profit:view") ? { revenue: round2(live.reduce((t, o) => t + o.profit.revenue, 0)), contribution: round2(live.reduce((t, o) => t + o.profit.contribution, 0)), overhead: round2(live.reduce((t, o) => t + o.profit.overhead, 0)), net: round2(live.reduce((t, o) => t + o.profit.netProfit, 0)) } : null;
  return {
    customer,
    totals: {
      ordered: round2(live.reduce((t, o) => t + o.total, 0)),
      invoiced: billed ? total(billed.filter((i) => i.status !== "CANCELLED")) : null,
      received: received ? total(received) : null,
      advance: received ? round2(received.reduce((t, r) => t + r.advance, 0)) : null,
      due: billed ? round2(billed.reduce((t, i) => t + i.due, 0)) : null,
      profit,
    },
    inquiries,
    quotations: quotations.map(({ items, ...q }) => ({ id: q.id, no: q.no, revision: q.revision, date: q.date, status: q.status, validUntil: q.validUntil, total: quotationTotals({ ...q, items }).total })),
    orders: forOrderViewer(orders, actor),
    purchases: purchases?.map(({ items, payments, ...p }) => ({ ...p, total: poTotals({ ...p, items }).grand, paid: total(payments) })) ?? null,
    deliveries: deliveries.map(({ items, ...d }) => ({ ...d, qty: items.reduce((t, i) => t + num(i.qty), 0) })),
    invoices: billed ?? null,
    receipts: received ?? null,
    creditNotes,
  };
}
