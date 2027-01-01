import { getOrder } from "@/features/gifts/server/orders";
import { quotationTotals } from "@/features/gifts/server/quotations";
import type { Actor } from "@/lib/auth/actor";
import { costTypeLabel } from "@/lib/cost-types";
import { num, round2 } from "@/lib/money";
import { can } from "@/lib/permissions";
import { PO_NOS } from "@/lib/po-numbers";
import { poTotals } from "@/lib/po-total";
import { db } from "@/lib/prisma/client";

/** Every order, to choose one by its number, the customer's PO, our PO or the inquiry. */
export function orderChoices() {
  return db().giftOrder.findMany({
    orderBy: [{ date: "desc" }, { no: "desc" }],
    select: { id: true, no: true, customerPoNo: true, customer: { select: { name: true } }, inquiry: { select: { no: true } }, purchaseOrders: PO_NOS },
  });
}

export interface ReportEvent {
  id: string;
  date: Date;
  /** Order of the steps of one day. */
  rank: number;
  stage: "Inquiry" | "Quotation" | "Order" | "Purchase" | "Costs" | "Delivery" | "Billing" | "Payment";
  text: string;
  no?: string;
  href?: string;
  who?: string | null;
  amount?: number;
}

export interface CashRow {
  id: string;
  date: Date;
  no: string;
  href?: string;
  text: string;
  party: string | null;
  account: string | null;
  in: number;
  out: number;
  /** Money of this order in hand after it (below zero: our own money is in the order). */
  balance: number;
}

const names = (items: { description: string; qty: unknown }[]) => items.map((i) => `${i.description} × ${num(i.qty)}`).join(", ");
const piecesOf = (items: { qty: unknown }[]) => items.reduce((t, i) => t + num(i.qty), 0);
/** The day of a moment in Bangladesh. */
const dayOf = (at: Date) => new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(at)}T00:00:00Z`);

/**
 * One order from the inquiry to its closing: every step in order of time, all money that came in
 * and went out for it, what is still open, and its result.
 */
export async function orderReport(orderId: string, actor: Actor) {
  const order = await getOrder(orderId);
  const { inquiryId } = order;
  const ofOrder = { invoice: { orderId, status: { not: "CANCELLED" as const } } };
  const [inquiry, quotations, samples, pos, grns, payments, receipts, creditNotes, expenses] = await Promise.all([
    inquiryId ? db().giftInquiry.findUnique({ where: { id: inquiryId }, include: { items: { orderBy: { lineNo: "asc" }, include: { offers: { orderBy: { createdAt: "asc" }, include: { supplier: { select: { name: true } } } } } } } }) : null,
    inquiryId ? db().giftQuotation.findMany({ where: { inquiryId }, orderBy: [{ date: "asc" }, { no: "asc" }, { revision: "asc" }], include: { items: { select: { qty: true, unitPrice: true, unitCost: true } } } }) : [],
    inquiryId ? db().giftSample.findMany({ where: { inquiryId }, include: { supplier: { select: { name: true } }, account: { select: { name: true } } } }) : [],
    db().purchaseOrder.findMany({ where: { giftOrderId: orderId }, include: { supplier: { select: { name: true } }, items: { select: { description: true, qty: true, unitCost: true } } } }),
    db().goodsReceipt.findMany({ where: { po: { giftOrderId: orderId } }, include: { warehouse: { select: { name: true } }, po: { select: { id: true, supplier: { select: { name: true } } } }, items: { select: { qty: true, unitCost: true, rejectedQty: true, damagedQty: true } } } }),
    db().supplierPayment.findMany({ where: { po: { giftOrderId: orderId } }, include: { supplier: { select: { name: true } }, account: { select: { name: true } }, po: { select: { no: true } } } }),
    db().customerReceipt.findMany({
      where: { OR: [{ giftOrderId: orderId }, { allocations: { some: ofOrder } }] },
      include: { account: { select: { name: true } }, customer: { select: { name: true } }, allocations: { select: { amount: true, invoice: { select: { no: true, orderId: true } } } }, refunds: { where: { cancelledAt: null }, include: { account: { select: { name: true } } } } },
    }),
    db().giftCreditNote.findMany({ where: { orderId }, include: { invoice: { select: { id: true, no: true } } } }),
    db().giftOrderExpense.findMany({ where: { orderId, cancelledAt: null }, include: { supplier: { select: { name: true } }, account: { select: { name: true } } } }),
  ]);
  const ids = (rows: { id: string }[]) => rows.map((r) => r.id);
  const approvals = await db().approvalEvent.findMany({
    where: { OR: [{ entityType: "GIFT_ORDER", entityId: orderId }, { entityType: "GIFT_QUOTATION", entityId: { in: ids(quotations) } }, { entityType: "PURCHASE_ORDER", entityId: { in: ids(pos) } }, { entityType: "GIFT_INVOICE", entityId: { in: ids(order.invoices) } }] },
    orderBy: { at: "asc" },
  });

  // ── Steps
  const events: ReportEvent[] = [];
  const add = (event: ReportEvent) => events.push(event);
  if (inquiry) {
    add({ id: inquiry.id, date: inquiry.date, rank: 0, stage: "Inquiry", text: `Inquiry received: ${names(inquiry.items)}`, no: inquiry.no, href: `/gifts/inquiries/${inquiry.id}`, who: inquiry.ownerName });
    for (const item of inquiry.items) {
      for (const offer of item.offers) {
        add({ id: offer.id, date: offer.offerDate ?? dayOf(offer.createdAt), rank: 1, stage: "Inquiry", text: `Offer of ${offer.supplier.name} for ${item.description}: ${num(offer.unitPrice)} ${offer.currency} per piece${offer.isSelected ? " (chosen)" : ""}` });
      }
    }
  }
  for (const s of samples) {
    add({ id: `${s.id}-r`, date: s.requestedAt, rank: 1, stage: "Inquiry", text: `Sample asked for: ${s.description}${s.supplier ? ` from ${s.supplier.name}` : ""}`, no: s.no });
    if (s.receivedAt) add({ id: `${s.id}-i`, date: s.receivedAt, rank: 2, stage: "Inquiry", text: `Sample received: ${s.description}`, no: s.no, amount: num(s.cost) });
    if (s.decidedAt) add({ id: `${s.id}-d`, date: s.decidedAt, rank: 2, stage: "Inquiry", text: `Sample ${s.status === "APPROVED" ? "approved" : "rejected"}${s.customerFeedback ? `: ${s.customerFeedback}` : ""}`, no: s.no });
  }
  const docOf = new Map<string, { no: string; href: string; stage: ReportEvent["stage"]; rank: number }>();
  for (const q of quotations) {
    const no = `${q.no} rev ${q.revision}`;
    const href = `/gifts/quotations/${q.id}`;
    docOf.set(q.id, { no, href, stage: "Quotation", rank: 4 });
    add({ id: q.id, date: q.date, rank: 3, stage: "Quotation", text: q.revision ? `Quotation revised (revision ${q.revision})` : "Quotation made", no, href, amount: quotationTotals(q).total });
  }
  docOf.set(orderId, { no: order.no, href: `/gifts/orders/${orderId}`, stage: "Order", rank: 6 });
  add({ id: order.id, date: order.date, rank: 5, stage: "Order", text: `Order confirmed${order.customerPoNo ? ` with customer PO ${order.customerPoNo}` : ""}: ${names(order.items)}`, no: order.no, href: `/gifts/orders/${order.id}`, who: order.ownerName, amount: order.totals.total });
  const costOf = (items: { qty: unknown; unitCost: unknown }[]) => round2(items.reduce((t, i) => t + num(i.qty) * num(i.unitCost), 0));
  for (const p of pos) {
    docOf.set(p.id, { no: p.no, href: `/purchase/orders/${p.id}`, stage: "Purchase", rank: 8 });
    add({ id: p.id, date: p.date, rank: 7, stage: "Purchase", text: `Purchase order to ${p.supplier.name}${p.status === "CANCELLED" ? " (cancelled)" : ""}: ${names(p.items)}`, no: p.no, href: `/purchase/orders/${p.id}`, amount: poTotals(p).grand });
  }
  for (const g of grns) {
    const bad = g.items.reduce((t, i) => t + num(i.rejectedQty) + num(i.damagedQty), 0);
    add({ id: g.id, date: g.date, rank: 9, stage: "Purchase", text: `Goods received from ${g.po.supplier.name} into ${g.warehouse.name}: ${piecesOf(g.items)} pieces${bad ? `, ${bad} rejected or damaged` : ""}`, no: g.no, href: `/purchase/orders/${g.po.id}`, amount: costOf(g.items) });
  }
  for (const e of expenses) add({ id: e.id, date: e.date, rank: 10, stage: "Costs", text: `${costTypeLabel(e.type)}${e.description ? `: ${e.description}` : ""}${e.paidFrom === "STOCK" ? " (from stock)" : ""}`, no: e.no, amount: num(e.amount) });
  for (const d of order.deliveries) add({ id: d.id, date: d.date, rank: 11, stage: "Delivery", text: `Delivered ${d.qty} pieces${d.freeQty ? ` (${d.freeQty} of them free)` : ""} from ${d.warehouse.name}${d.receivedBy ? `, received by ${d.receivedBy}` : ""}`, no: d.no, href: `/gifts/deliveries/${d.id}` });
  for (const i of order.invoices) {
    docOf.set(i.id, { no: i.billNo ?? i.no, href: `/gifts/bills/${i.id}`, stage: "Billing", rank: 13 });
    add({ id: i.id, date: i.date, rank: 12, stage: "Billing", text: `Invoice made${i.status === "CANCELLED" ? " (cancelled later)" : ""}`, no: i.no, href: `/gifts/invoices/${i.id}`, amount: num(i.total) });
    if (i.billSubmittedAt) add({ id: `${i.id}-bill`, date: i.billSubmittedAt, rank: 14, stage: "Billing", text: `Bill submitted to ${order.customer.name}${i.billReceivedBy ? `, received by ${i.billReceivedBy}` : ""}`, no: i.billNo ?? i.no, href: `/gifts/bills/${i.id}`, who: i.billSubmittedBy, amount: num(i.total) });
  }
  for (const c of creditNotes) add({ id: c.id, date: c.date, rank: 15, stage: "Billing", text: `Credit note on ${c.invoice.no}: ${c.reason}`, no: c.no, href: `/gifts/invoices/${c.invoice.id}`, amount: num(c.total) });
  for (const a of approvals) {
    // The submission of a bill is already there, on the day the customer got it.
    if (/^Bill .* submitted$/.test(a.action)) continue;
    const doc = docOf.get(a.entityId);
    if (doc) add({ id: a.id, date: dayOf(a.at), rank: doc.rank, stage: doc.stage, text: `${a.action}${{ APPROVED: ": approved", REJECTED: ": rejected", REQUESTED: ": asked for approval", DONE: "" }[a.decision] ?? ""}${a.reason ? ` (${a.reason})` : ""}`, no: doc.no, href: doc.href, who: a.userName });
  }

  // ── Money
  const cash: Omit<CashRow, "balance">[] = [];
  let taxKept = 0;
  for (const r of receipts) {
    const sumOf = (rows: { amount: unknown }[]) => rows.reduce((t, a) => t + num(a.amount), 0);
    const own = r.giftOrderId === orderId;
    // An advance for this order is its money, but for what was used on another order.
    const settled = round2(own ? num(r.amount) - sumOf(r.allocations.filter((a) => a.invoice.orderId !== orderId)) : sumOf(r.allocations.filter((a) => a.invoice.orderId === orderId)));
    if (Math.abs(settled) < 0.01) continue;
    // Tax the customer kept back settles the bill, but no money comes in for it.
    const kept = round2(((num(r.vatKept) + num(r.aitKept)) * settled) / num(r.amount));
    taxKept = round2(taxKept + kept);
    const href = `/finance/receipts/${r.id}`;
    const bills = [...new Set(r.allocations.filter((a) => a.invoice.orderId === orderId).map((a) => a.invoice.no))].join(", ");
    const text = `${own ? "Advance from the customer" : "Payment from the customer"}${bills ? ` for ${bills}` : ""}${kept ? `; ${kept.toFixed(2)} VAT and AIT kept back` : ""}`;
    cash.push({ id: r.id, date: r.date, no: r.no, href, text, party: r.customer.name, account: r.account?.name ?? null, in: round2(settled - kept), out: 0 });
    add({ id: r.id, date: r.date, rank: 16, stage: "Payment", text, no: r.no, href, amount: settled });
    if (!own) continue;
    for (const f of r.refunds) {
      cash.push({ id: f.id, date: f.date, no: f.no, href, text: `Refund to the customer: ${f.reason}`, party: r.customer.name, account: f.account.name, in: 0, out: num(f.amount) });
      add({ id: f.id, date: f.date, rank: 17, stage: "Payment", text: `Refund to the customer: ${f.reason}`, no: f.no, href, amount: num(f.amount) });
    }
  }
  for (const p of payments) {
    const row = { id: p.id, date: p.date, no: p.no, href: `/purchase/payments/${p.id}`, text: `Paid to the supplier for ${p.po!.no}` };
    cash.push({ ...row, party: p.supplier.name, account: p.account?.name ?? null, in: 0, out: num(p.amount) });
    add({ ...row, rank: 16, stage: "Payment", text: `${row.text}: ${p.supplier.name}`, amount: num(p.amount) });
  }
  for (const e of expenses) {
    if (e.paidFrom !== "CASH" && e.paidFrom !== "BANK") continue;
    // Packaging bought for more than this order was paid in full.
    const out = num(e.boughtAmount) || num(e.amount);
    cash.push({ id: e.id, date: e.date, no: e.no, text: `${costTypeLabel(e.type)}${e.description ? `: ${e.description}` : ""}${out !== num(e.amount) ? ` (${num(e.amount).toFixed(2)} used on this order, the rest is in stock)` : ""}`, party: e.supplier?.name ?? null, account: e.account?.name ?? null, in: 0, out });
  }
  for (const s of samples) {
    if (!s.receivedAt || num(s.cost) <= 0 || s.paidFrom === "PAYABLE") continue;
    cash.push({ id: s.id, date: s.receivedAt, no: s.no, text: `Sample: ${s.description}`, party: s.supplier?.name ?? null, account: s.account?.name ?? null, in: 0, out: num(s.cost) });
  }
  cash.sort((a, b) => a.date.getTime() - b.date.getTime() || b.in - a.in);
  let balance = 0;
  const cashRows: CashRow[] = cash.map((row) => ({ ...row, balance: (balance = round2(balance + row.in - row.out)) }));
  const sum = (rows: { amount: number }[]) => round2(rows.reduce((t, r) => t + r.amount, 0));
  const cashIn = round2(cash.reduce((t, r) => t + r.in, 0));
  const cashOut = round2(cash.reduce((t, r) => t + r.out, 0));

  // Owed to suppliers without a purchase order. Such a payment is made on the supplier, not on the order.
  const onCredit = [
    ...expenses.filter((e) => e.paidFrom === "PAYABLE").map((e) => ({ id: e.id, date: e.date, no: e.no, text: costTypeLabel(e.type), party: e.supplier?.name ?? null, amount: num(e.boughtAmount) || num(e.amount) })),
    ...samples.filter((s) => s.receivedAt && s.paidFrom === "PAYABLE" && num(s.cost) > 0).map((s) => ({ id: s.id, date: s.receivedAt!, no: s.no, text: `Sample: ${s.description}`, party: s.supplier?.name ?? null, amount: num(s.cost) })),
  ];
  const first = events.reduce((t, e) => Math.min(t, e.date.getTime()), order.date.getTime());
  const closedAt = order.status === "CLOSED" ? approvals.filter((a) => a.entityType === "GIFT_ORDER" && a.action === "Close").at(-1)?.at : undefined;
  const end = closedAt ? dayOf(closedAt) : dayOf(new Date());

  return {
    order: {
      id: order.id,
      no: order.no,
      date: order.date,
      status: order.status,
      customerPoNo: order.customerPoNo,
      customerPoDate: order.customerPoDate,
      deliveryDate: order.deliveryDate,
      ownerName: order.ownerName,
      customer: order.customer,
      company: order.company,
      inquiry: order.inquiry,
      quotation: order.quotation,
      supplierPos: pos.filter((p) => p.status !== "CANCELLED").map((p) => ({ id: p.id, no: p.no })),
      totals: order.totals,
      billing: order.billing,
      startedAt: new Date(first),
      closedAt: closedAt ? end : null,
      days: Math.round((end.getTime() - first) / 86_400_000),
    },
    items: order.items.map(({ id, lineNo, description, unitPrice, orderedQty, purchasedQty, receivedQty, deliveredQty, freeQty, freeCost, invoicedQty, returnedQty }) => ({ id, lineNo, description, unitPrice, orderedQty, purchasedQty, receivedQty, deliveredQty, freeQty, freeCost: can(actor.role, "profit:view") ? freeCost : 0, invoicedQty, returnedQty })),
    events: events.sort((a, b) => a.date.getTime() - b.date.getTime() || a.rank - b.rank),
    cash: cashRows,
    money: {
      in: cashIn,
      out: cashOut,
      net: round2(cashIn - cashOut),
      taxKept,
      toReceive: order.status === "CANCELLED" ? 0 : order.billing.toPay,
      /** Goods received on purchase orders and not paid yet. */
      toPaySuppliers: round2(order.purchaseOrders.filter((p) => p.status !== "CANCELLED").reduce((t, p) => t + Math.max(0, p.due), 0)),
      onCredit: sum(onCredit),
    },
    onCredit,
    profit: can(actor.role, "profit:view") ? order.profit.order : null,
    openPoints: order.closeChecks,
  };
}
