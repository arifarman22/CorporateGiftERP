/**
 * End-to-end smoke test of the corporate gifts lifecycle against an EMPTY, throwaway
 * database (never Neon production). Seeds, then runs inquiry → sourcing (split suppliers)
 * → quotation → approval → acceptance → PO → goods receipt (with rejects) → delivery →
 * invoice → receipt (+ advance) → credit note, and checks the ledger, stock and profit rules.
 *
 *   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55433/postgres?sslmode=disable npx tsx scripts/flow-check.ts
 */
import "dotenv/config";
import assert from "node:assert/strict";
import { seed } from "../prisma/seed";
import type { Business } from "@/generated/prisma/client";
import { ACC } from "@/lib/accounting";
import { businessFromCookies } from "@/lib/business";
import { db } from "@/lib/prisma/client";
import type { Actor } from "@/lib/auth/actor";
import * as masters from "@/features/masters/server";
import * as inq from "@/features/gifts/server/inquiries";
import * as qt from "@/features/gifts/server/quotations";
import * as ord from "@/features/gifts/server/orders";
import * as pur from "@/features/purchase/server";
import * as stk from "@/features/inventory/server";
import * as fin from "@/features/finance/server";
import { listApprovals } from "@/features/approvals/server";
import { getGiftsSettings, giftsSettingsSchema, saveSettings, getCompany } from "@/features/admin/settings";
import { addDueNotices, listNotifications, markRead } from "@/features/notifications/server";
import { listReminders } from "@/features/gifts/server/reminders";
import { dailyReport, inquiryReport } from "@/features/gifts/server/inquiry-report";
import { conditionOf, saveTarget, targetReport, targetSchema } from "@/features/gifts/server/targets";
import { lostReasonOf } from "@/lib/lost-reasons";
import { itemReport } from "@/features/gifts/server/item-report";
import { dashboard } from "@/features/dashboard/server";
import { forOrderViewer } from "@/lib/redact";
import { todayIso } from "@/lib/validation";

const today = new Date().toISOString().slice(0, 10);
let step = 0;
const ok = (label: string) => console.log(`  ✓ ${++step}. ${label}`);
async function rejects(label: string, fn: () => Promise<unknown>, pattern: RegExp) {
  await assert.rejects(fn, (e: Error) => pattern.test(e.message), label);
  ok(`refused: ${label}`);
}

async function main() {
  const url = process.env.DATABASE_URL ?? "";
  if (/neon\.tech/.test(url)) throw new Error("flow-check writes test data; point DATABASE_URL at a throwaway database, not Neon.");
  const prisma = db();
  if ((await prisma.giftInquiry.count()) > 0) throw new Error("Database is not empty; use a fresh one.");

  await seed(prisma, { phone: "01700000000", password: "Check@12345" });
  // This check pays before anything came in; the limit has its own checks in accounts-check.ts.
  await prisma.account.updateMany({ where: { code: { in: [ACC.CASH, ACC.BANK, ACC.MOBILE_BANKING] } }, data: { allowOverdraft: true } });
  const owner = await prisma.user.findFirstOrThrow({ where: { role: "OWNER" } });
  const actor: Actor = { id: owner.id, name: owner.name, role: "OWNER" };
  const sales: Actor = { id: owner.id, name: "Sales", role: "SALES" };
  const wh = await prisma.warehouse.findFirstOrThrow({ where: { code: "MAIN" } });
  ok("seeded chart of accounts, warehouse, settings, owner");
  // The margin rules are checked first without fixed stages; the stages have their own checks below.
  const stage = (who: string, limit: number | null = null, name = "") => ({ name, role: who.includes("-") ? null : who, userId: who.includes("-") ? who : null, limit });
  const setStages = async (change: { quotationApproval?: unknown[]; poApproval?: unknown[]; paymentApproval?: unknown[]; autoPurchase?: boolean; autoInvoice?: boolean }) => saveSettings({ company: await getCompany(), gifts: giftsSettingsSchema.parse({ ...(await getGiftsSettings()), ...change }) });
  const shown = (list: { role: string | null; limit: number | null }[]) => list.map((x) => `${x.role}:${x.limit}`);
  // Limits saved before the stages could be arranged keep working.
  const { quotationApproval, poApproval, ...rules } = await getGiftsSettings();
  assert.deepEqual([shown(quotationApproval), shown(poApproval)], [["BUSINESS_MANAGER:null", "GENERAL_MANAGER:null", "OWNER:5"], ["ACCOUNTS_OFFICER:null", "OWNER:null"]]);
  await prisma.setting.update({ where: { key: "gifts" }, data: { value: { ...rules, minMarginPct: 15, gmMarginPct: 10, ownerMarginPct: null, quotationStages: 1, poApprovalLimit: 1000, poGmLimit: 0, poOwnerLimit: 9000 } } });
  const old = await getGiftsSettings();
  assert.deepEqual([shown(old.quotationApproval), shown(old.poApproval)], [["BUSINESS_MANAGER:null", "GENERAL_MANAGER:10"], ["BUSINESS_MANAGER:1000", "OWNER:9000"]]);
  ok("approval limits saved by the earlier version become stages");
  await setStages({ quotationApproval: [stage("BUSINESS_MANAGER", 15), stage("GENERAL_MANAGER", 10), stage("OWNER", 5)], poApproval: [], autoPurchase: false, autoInvoice: false });

  const customer = await masters.createCustomer(masters.customerSchema.parse({ name: "Acme Pharma Ltd", creditDays: 30, contacts: [{ name: "Ms. Rahman", isPrimary: true }] }));
  const supA = await masters.createSupplier(masters.supplierSchema.parse({ name: "Dhaka Gifts" }));
  const supB = await masters.createSupplier(masters.supplierSchema.parse({ name: "Shenzhen Promo", type: "IMPORTED", country: "China" }));
  assert.deepEqual([customer.code, supA.code, supB.code], ["100001", "10001", "20001"]);
  ok(`masters: ${customer.code}, ${supA.code}, ${supB.code}; customers, local and imported suppliers have their own numbers`);

  // ── Inquiry and sourcing
  const inquiry = await inq.createInquiry(
    inq.inquirySchema.parse({ customerId: customer.id, date: today, items: [{ description: "Branded steel water bottle", qty: 100, printingCost: 20 }] }),
    actor,
  );
  const item = (await inq.getInquiry(inquiry.id)).items[0];
  const offerA = await inq.addOffer(item.id, inq.offerSchema.parse({ supplierId: supA.id, unitPrice: 300 }));
  const offerB = await inq.addOffer(item.id, inq.offerSchema.parse({ supplierId: supB.id, unitPrice: 2.5, currency: "usd", exchangeRate: 110 }));
  assert.equal((await prisma.giftInquiry.findUniqueOrThrow({ where: { id: inquiry.id } })).status, "SOURCING");
  ok(`inquiry ${inquiry.no} → SOURCING with 2 offers (300 BDT vs 275 BDT landed)`);

  await rejects("split quantities must equal the item quantity", () => inq.selectOffers(item.id, { selections: [{ offerId: offerA.id, qty: 50 }], reason: null }), /quantit/i);
  await rejects("dearer offer needs a reason", () => inq.selectOffers(item.id, { selections: [{ offerId: offerA.id, qty: 60 }, { offerId: offerB.id, qty: 40 }], reason: null }), /reason/i);
  await inq.selectOffers(item.id, { selections: [{ offerId: offerA.id, qty: 60 }, { offerId: offerB.id, qty: 40 }], reason: "Local stock for urgent half" });
  const costed = (await inq.getInquiry(inquiry.id)).items[0];
  assert.equal(Number(costed.purchaseCost), 290); // (60×300 + 40×275) / 100
  ok("split 60/40 between suppliers; purchase cost = weighted 290");

  // ── Quotation
  const quote = await qt.createQuotationFromInquiry(inquiry.id, { pricingMethod: "MARGIN", pct: 25 }, actor);
  let q = await qt.getQuotation(quote.id);
  assert.equal(Number(q.items[0].unitCost), 310); // 290 + 20 printing
  assert.equal(Number(q.items[0].unitPrice), 413.33); // 310 / (1 − 0.25)
  ok(`quotation ${q.no} rev ${q.revision}: cost 310 → price 413.33 at 25% margin (markup ${Number(q.items[0].markupPct).toFixed(2)}%)`);

  await qt.updateQuotation(quote.id, qt.quotationUpdateSchema.parse({ date: today, pricingMethod: "MARGIN", vatPct: 0, items: [{ id: q.items[0].id, unitPrice: 340, description: q.items[0].description }] }));
  q = await qt.getQuotation(quote.id);
  assert.equal(q.lowMarginLines, 1);
  await qt.submitQuotation(quote.id, sales);
  assert.equal((await qt.getQuotation(quote.id)).status, "PENDING_APPROVAL");
  ok("price below 15% minimum margin → flagged and sent for approval");

  await rejects("approved/pending versions are locked", () => qt.updateQuotation(quote.id, qt.quotationUpdateSchema.parse({ date: today, pricingMethod: "MARGIN", items: [{ id: q.items[0].id, unitPrice: 500, description: "x" }] })), /draft|revision|lock/i);
  await qt.decideQuotation(quote.id, { approve: true, reason: "Strategic account" }, actor);
  await qt.sendQuotation(quote.id, actor);
  assert.equal((await prisma.giftInquiry.findUniqueOrThrow({ where: { id: inquiry.id } })).status, "QUOTED");
  const rev2 = await qt.reviseQuotation(quote.id, actor);
  assert.equal((await qt.getQuotation(quote.id)).status, "SUPERSEDED");
  await rejects("superseded revision cannot be accepted", () => qt.acceptQuotation(quote.id, qt.acceptSchema.parse({}), actor), /./);
  await qt.updateQuotation(rev2.id, qt.quotationUpdateSchema.parse({ date: today, pricingMethod: "MARGIN", vatPct: 0, items: [{ id: (await qt.getQuotation(rev2.id)).items[0].id, unitPrice: 400, description: "Branded steel water bottle" }] }));
  await qt.submitQuotation(rev2.id, actor);
  await qt.sendQuotation(rev2.id, actor);
  const order0 = await qt.acceptQuotation(rev2.id, qt.acceptSchema.parse({ customerPoNo: "PO-ACME-77" }), actor);
  assert.equal((await prisma.giftInquiry.findUniqueOrThrow({ where: { id: inquiry.id } })).status, "WON");
  ok(`revision 2 approved, sent, accepted → order ${order0.no}; inquiry WON`);

  // ── Release, purchase and receipt
  let order = await ord.getOrder(order0.id);
  const line = order.items[0];
  const early = { orderItemId: line.id, qty: 1 };
  await rejects("buying before the order is released", () => ord.createOrderPurchase(order.id, ord.orderPoSchema.parse({ supplierId: supA.id, date: today, items: [{ ...early, unitCost: 300 }] }), actor), /not released/);
  await rejects("a PO for an order that is not released", () => pur.createPurchaseOrder(pur.poSchema.parse({ supplierId: supA.id, date: today, giftOrderId: order.id, items: [{ productId: line.productId, description: "x", qty: 1, unitCost: 1 }] }), actor), /not released/);
  await rejects("delivering before release", () => ord.createDelivery(order.id, ord.deliverySchema.parse({ date: today, warehouseId: wh.id, items: [early] }), actor), /not released/);
  await rejects("billing before release", () => ord.createInvoice(order.id, ord.invoiceSchema.parse({ date: today, items: [early] }), actor), /not released/);
  await ord.releaseOrder(order.id, { note: "Go" }, actor);
  await rejects("releasing twice", () => ord.releaseOrder(order.id, { note: null }, actor), /already released/);
  const plan = await ord.purchasePlan(order.id, wh.id);
  assert.equal(plan[0].toBuy, 100);
  const po = await ord.createOrderPurchase(order.id, ord.orderPoSchema.parse({ supplierId: supA.id, date: today, items: [{ orderItemId: line.id, qty: 100, unitCost: 300 }] }), actor);
  const poFull = await pur.getPurchaseOrder(po.id);
  ok(`purchase plan says buy 100 → ${poFull.no} (${poFull.status})`);
  if (poFull.status === "PENDING_APPROVAL") await pur.decidePurchaseOrder(po.id, pur.poDecisionSchema.parse({ approve: true }), actor);

  await pur.receiveGoods(po.id, pur.receiveSchema.parse({ date: today, warehouseId: wh.id, items: [{ poItemId: poFull.items[0].id, qty: 90, rejectedQty: 6, damagedQty: 4 }] }), actor);
  const poAfter = await pur.getPurchaseOrder(po.id);
  assert.equal(poAfter.status, "PARTIALLY_RECEIVED");
  order = await ord.getOrder(order.id);
  assert.equal(order.items[0].receivedQty, 90);
  assert.equal(order.items[0].reservedQty, 90);
  ok("GRN: 90 accepted, 6 rejected, 4 damaged → PO partially received, 90 auto-reserved to the line");

  // ── Delivery, invoice
  await rejects("cannot deliver more than in stock", () => ord.createDelivery(order.id, ord.deliverySchema.parse({ date: today, warehouseId: wh.id, items: [{ orderItemId: line.id, qty: 95 }] }), actor), /stock|available|only/i);
  await ord.createDelivery(order.id, ord.deliverySchema.parse({ date: today, warehouseId: wh.id, items: [{ orderItemId: line.id, qty: 90 }] }), actor);
  order = await ord.getOrder(order.id);
  assert.equal(order.status, "PARTIALLY_DELIVERED");
  ok("delivered 90 of 100 → PARTIALLY_DELIVERED; no negative stock allowed");

  const inv = await ord.createInvoice(order.id, ord.invoiceSchema.parse({ date: today, items: [{ orderItemId: line.id, qty: 90 }] }), actor);
  await rejects("no billing beyond ordered quantity", () => ord.createInvoice(order.id, ord.invoiceSchema.parse({ date: today, items: [{ orderItemId: line.id, qty: 20 }] }), actor), /bill|invoice|ordered|only/i);
  ok(`invoice ${inv.no} for 90 × 400 = 36,000`);

  // ── Money in, advance, credit note
  await fin.createReceipt(fin.receiptSchema.parse({ customerId: customer.id, date: today, amount: 40000, method: "BANK", allocations: [{ invoiceId: inv.id, amount: 30000 }] }), actor);
  let open = await fin.customerOpenItems(customer.id);
  ok("receipt 40,000: 30,000 applied, 10,000 held as customer advance");
  const advanceReceipt = (await prisma.customerReceipt.findFirstOrThrow()).id;
  await fin.applyAdvance({ receiptId: advanceReceipt, invoiceId: inv.id, amount: 4000, date: new Date(today) }, actor);
  await fin.createCreditNote(fin.creditNoteSchema.parse({ invoiceId: inv.id, date: today, reason: "2 bottles dented", warehouseId: wh.id, items: [{ orderItemId: line.id, qty: 2, returnQty: 2 }] }), actor);
  await rejects("credit beyond the billed quantity", () => fin.createCreditNote(fin.creditNoteSchema.parse({ invoiceId: inv.id, date: today, reason: "too much", items: [{ orderItemId: line.id, qty: 89 }] }), actor), /Only 88 .*can still be credited/);
  const invoice = await fin.getInvoice(inv.id);
  assert.equal(invoice.outstanding, 1200); // 36,000 − 30,000 − 4,000 − 800
  ok(`advance 4,000 applied + credit note 800 → invoice open ${invoice.outstanding.toFixed(2)}`);
  open = await fin.customerOpenItems(customer.id);
  void open;

  // ── Discounts and stock valuation
  const mug = await prisma.product.create({ data: { sku: "CHECK-MUG", name: "Mug" } });
  const inquiry2 = await inq.createInquiry(inq.inquirySchema.parse({ customerId: customer.id, date: today, items: [{ productId: mug.id, description: "Mug", qty: 100, purchaseCost: 100 }] }), actor);
  const draft2 = await qt.createQuotationFromInquiry(inquiry2.id, { pricingMethod: "MARGIN", pct: 50 }, actor);
  const mugLine = (await qt.getQuotation(draft2.id)).items[0];
  const withDiscount = (discount: number) => qt.updateQuotation(draft2.id, qt.quotationUpdateSchema.parse({ date: today, pricingMethod: "MARGIN", discount, items: [{ id: mugLine.id, unitPrice: 200, description: "Mug" }] }));
  await rejects("discount above the quotation amount", () => withDiscount(20001), /discount/i);
  await withDiscount(12000);
  await qt.submitQuotation(draft2.id, sales);
  assert.equal((await qt.getQuotation(draft2.id)).status, "PENDING_APPROVAL");
  await qt.decideQuotation(draft2.id, { approve: false, reason: "Too much discount" }, actor);
  ok("discount that takes the margin below the minimum needs approval");
  await withDiscount(1000);
  await qt.submitQuotation(draft2.id, sales);
  assert.equal((await qt.getQuotation(draft2.id)).status, "APPROVED");
  await qt.sendQuotation(draft2.id, actor);
  const order2 = await qt.acceptQuotation(draft2.id, qt.acceptSchema.parse({}), actor);
  await ord.releaseOrder(order2.id, { note: null }, actor);
  const line2 = (await ord.getOrder(order2.id)).items[0];

  await stk.createAdjustment(stk.adjustmentSchema.parse({ kind: "ADJUST", date: today, productId: mug.id, warehouseId: wh.id, qty: 50, unitCost: 100, reason: "Opening stock" }), actor);
  const po2 = await ord.createOrderPurchase(order2.id, ord.orderPoSchema.parse({ supplierId: supB.id, date: today, items: [{ orderItemId: line2.id, qty: 50, unitCost: 300 }] }), actor);
  await pur.receiveGoods(po2.id, pur.receiveSchema.parse({ date: today, warehouseId: wh.id, items: [{ poItemId: (await pur.getPurchaseOrder(po2.id)).items[0].id, qty: 50 }] }), actor);
  await ord.createDelivery(order2.id, ord.deliverySchema.parse({ date: today, warehouseId: wh.id, items: [{ orderItemId: line2.id, qty: 100 }] }), actor);
  const mugMoves = await prisma.stockMove.findMany({ where: { productId: mug.id } });
  assert.equal(mugMoves.reduce((t, m) => t + Number(m.qty) * Number(m.unitCost), 0), 0);
  assert.equal((await ord.getOrder(order2.id)).profit.order.goodsCost, 20000); // 100 × average 200
  ok("old and new stock delivered together at the average cost; no value left on zero stock");

  const bill = (qty: number) => ord.createInvoice(order2.id, ord.invoiceSchema.parse({ date: today, items: [{ orderItemId: line2.id, qty }] }), actor);
  const [part, voided] = [await bill(33), await bill(30)];
  assert.equal(Number(part.discount), 330);
  await fin.cancelInvoice(voided.id, "Wrong quantity", actor);
  const rest = await bill(67);
  assert.equal(Number(rest.discount), 670);
  assert.equal(Number(part.total) + Number(rest.total), (await ord.getOrder(order2.id)).totals.total);
  ok("agreed discount is shared over partial invoices, skipping cancelled ones; invoices add up to the order");

  // ── Customer PO, dates and reminders
  const day = (n: number) => new Date(Date.parse(todayIso()) + n * 86_400_000).toISOString().slice(0, 10);
  const quoted = async (qty: number) => {
    const i = await inq.createInquiry(inq.inquirySchema.parse({ customerId: customer.id, date: today, followUpDate: day(-2), items: [{ productId: mug.id, description: "Mug", qty, purchaseCost: 100 }, { description: "Pen", qty: 10, purchaseCost: 10 }] }), actor);
    const draft = await qt.createQuotationFromInquiry(i.id, { pricingMethod: "MARGIN", pct: 50 }, actor);
    await qt.submitQuotation(draft.id, sales);
    await qt.sendQuotation(draft.id, actor);
    return { inquiry: i, quotation: await qt.getQuotation(draft.id) };
  };
  const third = await quoted(100);
  let due = await listReminders({ days: 7 });
  assert.deepEqual(due.followUps.filter((r) => r.recordId === third.inquiry.id).map((r) => r.daysLate), [2]);
  ok("inquiry follow-up date shows in the reminders, 2 days late");

  const [mugQ, penQ] = third.quotation.items;
  const accept = (unitPrice: number, who: Actor) =>
    qt.acceptQuotation(third.quotation.id, qt.acceptSchema.parse({ customerPoNo: "PO-3", customerPoDate: today, deliveryDate: day(-3), billSubmissionDate: day(5), creditDays: 10, items: [{ id: mugQ.id, qty: 80, unitPrice }, { id: penQ.id, qty: 0, unitPrice: 20 }] }), who);
  await rejects("sales accepting a PO under the minimum margin", () => accept(101, sales), /minimum margin/i);
  const order3 = await accept(190, sales);
  await ord.releaseOrder(order3.id, { note: null }, actor);
  const full3 = await ord.getOrder(order3.id);
  assert.deepEqual(full3.items.map((i) => [i.description, i.orderedQty, Number(i.unitPrice)]), [["Mug", 80, 190]]);
  assert.equal(full3.creditDays, 10);
  assert.equal(Number((await qt.getQuotation(third.quotation.id)).items[0].unitPrice), 200);
  ok("order follows the customer's PO (80 × 190, pen dropped); the quotation keeps what was quoted");

  due = await listReminders({ days: 7 });
  assert.equal(due.deliveries.find((r) => r.recordId === order3.id)?.daysLate, 3);
  assert.equal(due.bills.find((r) => r.recordId === order3.id)?.daysLate, -5);
  assert.equal((await listReminders({ days: 2 })).bills.some((r) => r.recordId === order3.id), false);
  assert.equal(due.followUps.some((r) => r.recordId === third.inquiry.id), false);
  ok("delivery 3 days late and bill due in 5 days are listed; the won inquiry needs no follow-up");

  await stk.createAdjustment(stk.adjustmentSchema.parse({ kind: "ADJUST", date: today, productId: mug.id, warehouseId: wh.id, qty: 80, unitCost: 100, reason: "Stock" }), actor);
  await ord.createDelivery(order3.id, ord.deliverySchema.parse({ date: today, warehouseId: wh.id, items: [{ orderItemId: full3.items[0].id, qty: 80 }] }), actor);
  const inv3 = await ord.createInvoice(order3.id, ord.invoiceSchema.parse({ date: day(-15), items: [{ orderItemId: full3.items[0].id, qty: 80 }] }), actor);
  assert.equal(inv3.dueDate?.toISOString().slice(0, 10), day(-5));
  due = await listReminders({ days: 7 });
  const late = due.payments.find((r) => r.recordId === inv3.id);
  assert.deepEqual([late?.daysLate, late?.amount], [5, 15200]);
  assert.equal([...due.deliveries, ...due.bills].some((r) => r.recordId === order3.id), false);
  ok("the order's 10 credit days set the due date; bill is 5 days late; delivery and bill reminders are gone");

  const paidPo = await ord.getOrder(order2.id);
  await pur.createSupplierPayment(pur.supplierPaymentSchema.parse({ supplierId: supB.id, date: today, amount: 5000, method: "BANK", poId: po2.id }), actor);
  assert.equal(paidPo.purchaseOrders[0].due, 15000);
  assert.equal((await ord.getOrder(order2.id)).purchaseOrders[0].due, 10000);
  ok("supplier due per PO: received 15,000 less paid 5,000 = 10,000");

  const money3 = await fin.getReceipt(advanceReceipt);
  assert.deepEqual([money3.applied, money3.unapplied, money3.allocations.length], [34000, 6000, 2]);
  ok("money receipt: 34,000 against invoices, 6,000 advance");

  // ── Results: dashboard, best and lost items
  const fourth = await quoted(7);
  await inq.setInquiryStatus(fourth.inquiry.id, { status: "LOST", reason: "Price too high" });
  const period = { from: new Date(day(-1)), to: new Date(day(1)) };
  const { pipeline } = await dashboard(period, "OWNER");
  assert.deepEqual([pipeline.received, pipeline.pending, pipeline.submitted, pipeline.won, pipeline.lost], [4, 0, 0, 3, 1]);
  assert.deepEqual(pipeline.byEmployee.map((e) => [e.name, e.received, e.won, e.lost, e.winRate]), [[owner.name, 4, 3, 1, 75]]);
  ok("dashboard: 4 RFQs received, 3 won, 1 lost, counted per employee");
  const items = await itemReport(period);
  const mugRow = items.best.find((b) => b.productId === mug.id)!;
  assert.deepEqual([mugRow.orders, mugRow.qty, mugRow.revenue, mugRow.cost], [2, 180, 34200, 28000]);
  assert.deepEqual(items.lost.map((l) => [l.description, l.qty, l.quotedPrice, l.reason]), [["Mug", 7, 200, "Price too high"], ["Pen", 10, 20, "Price too high"]]);
  const orderProfit = (await ord.listOrders()).reduce((t, o) => t + o.profit.contribution, 0);
  assert.equal(Math.round(items.best.reduce((t, b) => t + b.profit, 0) * 100), Math.round(orderProfit * 100));
  ok("best items add up to the profit of the orders; lost items carry the quoted price and the reason");

  // ── Approval levels and notifications, with a different person per role
  const person = async (name: string, role: "SALES_OFFICER" | "PROCUREMENT_OFFICER" | "ACCOUNTS_OFFICER" | "BUSINESS_MANAGER" | "GENERAL_MANAGER") =>
    ({ ...(await prisma.user.create({ data: { name, phone: `018${Math.random().toString().slice(2, 10)}`, role, passwordHash: "-" }, select: { id: true, name: true, role: true } })) }) as Actor;
  const seller = await person("Seller", "SALES_OFFICER");
  const buyer = await person("Buyer", "PROCUREMENT_OFFICER");
  const accountant = await person("Accountant", "ACCOUNTS_OFFICER");
  const bm = await person("Business manager", "BUSINESS_MANAGER");
  const gm = await person("General manager", "GENERAL_MANAGER");
  const inbox = async (who: Actor) => (await prisma.notification.findMany({ where: { userId: who.id, readAt: null, type: { not: "REMINDER" } }, orderBy: { createdAt: "asc" } })).map((n) => n.title);
  const clearAll = async () => { for (const who of [seller, buyer, accountant, bm, gm, actor]) await markRead(who); };
  const lowQuote = async (unitPrice: number) => {
    const i = await inq.createInquiry(inq.inquirySchema.parse({ customerId: customer.id, date: today, ownerId: seller.id, items: [{ productId: mug.id, description: "Mug", qty: 10, purchaseCost: 100 }] }), bm);
    const d = await qt.createQuotationFromInquiry(i.id, { pricingMethod: "MARGIN", pct: 50 }, seller);
    const line = (await qt.getQuotation(d.id)).items[0];
    await qt.updateQuotation(d.id, qt.quotationUpdateSchema.parse({ date: today, pricingMethod: "MARGIN", items: [{ id: line.id, unitPrice, description: "Mug" }] }));
    await qt.submitQuotation(d.id, seller);
    return { inquiry: i, id: d.id };
  };
  const steps = async (id: string) => (await qt.getQuotation(id)).approval!.steps.map((s) => `${s.role}:${s.status}`);
  const yes = { approve: true, reason: null };

  await clearAll();
  const deep = await lowQuote(102); // 2% margin: under all three limits (15, 10, 5)
  assert.deepEqual(await inbox(seller), [`Inquiry ${deep.inquiry.no} is assigned to you`]);
  assert.equal((await inbox(bm)).length, 1);
  assert.deepEqual([await inbox(gm), await inbox(actor)], [[], []]);
  ok("2% margin quotation: three levels; only the business manager is asked first; the inquiry's employee was told");
  await rejects("sales approving", () => qt.decideQuotation(deep.id, yes, seller), /Waiting for the Business Manager/);
  await qt.decideQuotation(deep.id, yes, bm);
  assert.equal((await qt.getQuotation(deep.id)).status, "PENDING_APPROVAL");
  assert.deepEqual(await steps(deep.id), ["BUSINESS_MANAGER:APPROVED", "GENERAL_MANAGER:PENDING", "OWNER:PENDING"]);
  assert.deepEqual([(await inbox(bm)).length, (await inbox(gm)).length, (await inbox(actor)).length], [0, 1, 0]);
  await rejects("sending before the last level signed", () => qt.sendQuotation(deep.id, actor), /waiting for approval/i);
  await rejects("business manager deciding the next level", () => qt.decideQuotation(deep.id, yes, bm), /Waiting for the General Manager/);
  assert.deepEqual([(await listApprovals(gm)).waiting.length, (await listApprovals(bm)).others.length, (await listApprovals(seller)).others.length], [1, 1, 1]);
  await qt.decideQuotation(deep.id, yes, gm);
  assert.equal((await inbox(actor)).length, 1);
  await qt.decideQuotation(deep.id, yes, actor);
  assert.equal((await qt.getQuotation(deep.id)).status, "APPROVED");
  assert.equal((await inbox(seller)).at(-1), `Quotation ${(await qt.getQuotation(deep.id)).no} rev 0 was approved`);
  ok("each level signs in turn, the next one is notified, and the requester hears the result");

  await clearAll();
  const middle = await lowQuote(114); // 12.3%: business manager only
  assert.deepEqual(await steps(middle.id), ["BUSINESS_MANAGER:PENDING"]);
  await qt.decideQuotation(middle.id, { approve: false, reason: "Raise the price" }, bm);
  assert.equal((await qt.getQuotation(middle.id)).status, "DRAFT");
  assert.match((await inbox(seller)).at(-1)!, /was rejected/);
  await qt.submitQuotation(middle.id, bm);
  await rejects("approving your own request", () => qt.decideQuotation(middle.id, yes, bm), /someone else/);
  assert.equal((await inbox(gm)).length, 1);
  ok("12% margin needs one level; rejection returns to draft; own request goes to the next manager up");
  await qt.reviseQuotation(middle.id, seller);
  assert.equal((await listApprovals(gm)).waiting.length, 0);
  assert.equal((await inbox(gm)).length, 0);
  ok("a new revision withdraws the waiting approval and its notification");

  const both = await lowQuote(102);
  await qt.decideQuotation(both.id, yes, actor);
  assert.deepEqual([(await qt.getQuotation(both.id)).status, ...(await steps(both.id))], ["APPROVED", "BUSINESS_MANAGER:APPROVED", "GENERAL_MANAGER:APPROVED", "OWNER:APPROVED"]);
  ok("the owner's approval covers the levels below");
  await qt.sendQuotation(both.id, actor);
  const bothLine = (await qt.getQuotation(both.id)).items[0];
  await rejects("business manager accepting a PO that needs the owner", () => qt.acceptQuotation(both.id, qt.acceptSchema.parse({ items: [{ id: bothLine.id, qty: 10, unitPrice: 101 }] }), bm), /Owner/);

  const settings = await getGiftsSettings();
  const valid = (quotationApproval: unknown[], poApproval: unknown[] = []) => giftsSettingsSchema.safeParse({ ...settings, quotationApproval, poApproval }).success;
  assert.deepEqual([valid([stage("OWNER"), stage("SALES_OFFICER")]), valid([stage("OWNER"), stage("OWNER", 5)]), valid([{ ...stage("OWNER"), role: null }]), valid([stage("TRANSPORT_COORDINATOR")]), valid([], [stage("SALES_OFFICER")])], [true, false, false, false, false]);
  await setStages({ poApproval: [stage("BUSINESS_MANAGER", 1000), stage("GENERAL_MANAGER", 5000), stage("OWNER", 20000)] });
  await clearAll();
  const buy = (qty: number) => pur.createPurchaseOrder(pur.poSchema.parse({ supplierId: supA.id, date: today, items: [{ productId: mug.id, description: "Mug", qty, unitCost: 100 }] }), buyer);
  assert.equal((await buy(10)).status, "ORDERED");
  const po8 = await buy(80);
  assert.equal(po8.status, "PENDING_APPROVAL");
  await rejects("a manager signing before the giver released", () => pur.decidePurchaseOrder(po8.id, yes, bm), /Waiting for Buyer/);
  await pur.decidePurchaseOrder(po8.id, yes, buyer);
  await rejects("receiving goods before approval", () => pur.receiveGoods(po8.id, pur.receiveSchema.parse({ date: today, warehouseId: wh.id, items: [{ poItemId: (po8 as never as { id: string }).id, qty: 1 }] }), buyer), /waiting for approval/i);
  const race = await Promise.allSettled([pur.decidePurchaseOrder(po8.id, yes, bm), pur.decidePurchaseOrder(po8.id, yes, bm)]);
  assert.deepEqual(race.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
  assert.equal((await pur.getPurchaseOrder(po8.id)).status, "PENDING_APPROVAL");
  await pur.decidePurchaseOrder(po8.id, yes, gm);
  assert.equal((await pur.getPurchaseOrder(po8.id)).status, "ORDERED");
  assert.match((await inbox(buyer)).at(-1)!, /was approved/);
  ok("PO 1,000 needs nobody; 8,000 needs two levels; a double click cannot sign twice");
  const po9 = await buy(300);
  assert.equal((await pur.getPurchaseOrder(po9.id)).approval!.steps.length, 4); // the release and three stages
  await pur.cancelPurchaseOrder(po9.id, "Not needed");
  assert.equal((await listApprovals(actor)).waiting.length, 0);
  ok("30,000 needs three levels; cancelling the PO withdraws the approval");

  // Stages in an order of one's own: accounts first, then one person, then the business manager
  const usual = await getGiftsSettings();
  const driver = await prisma.user.create({ data: { name: "Driver", phone: "01811111111", role: "TRANSPORT_COORDINATOR", passwordHash: "-" } });
  await rejects("a person who cannot open quotations as approver", () => setStages({ quotationApproval: [stage(driver.id)] }), /cannot open quotations/);
  await setStages({ quotationApproval: [stage("ACCOUNTS_OFFICER", null, "Cost check"), stage(buyer.id, null, "Supplier check"), stage("BUSINESS_MANAGER")] });
  await clearAll();
  const own = await lowQuote(200);
  assert.deepEqual((await qt.getQuotation(own.id)).approval!.steps.map((x) => [x.name, x.role, x.userName]), [["Cost check", "ACCOUNTS_OFFICER", null], ["Supplier check", "PROCUREMENT_OFFICER", "Buyer"], [null, "BUSINESS_MANAGER", null]]);
  assert.deepEqual([(await inbox(accountant)).length, (await inbox(buyer)).length, (await inbox(bm)).length], [1, 0, 0]);
  assert.equal((await listApprovals(accountant)).waiting.length, 1);
  await rejects("a general manager signing the stage of the accountant", () => qt.decideQuotation(own.id, yes, gm), /Waiting for the Accounts Officer to approve \(Cost check\)/);
  await setStages({ quotationApproval: [] });
  await qt.decideQuotation(own.id, yes, accountant);
  assert.deepEqual([(await inbox(buyer)).length, (await listApprovals(buyer)).waiting.length], [1, 1]);
  await rejects("a general manager signing the stage of a person", () => qt.decideQuotation(own.id, yes, gm), /Waiting for Buyer/);
  await qt.decideQuotation(own.id, yes, buyer);
  await qt.decideQuotation(own.id, yes, gm);
  assert.equal((await qt.getQuotation(own.id)).status, "APPROVED");
  ok("own stages: accounts, then one person, then the manager, each told in turn; a waiting quotation keeps its stages");
  assert.equal((await qt.getQuotation((await lowQuote(102)).id)).status, "APPROVED");
  ok("without stages a submitted quotation is approved at once");
  await setStages({ quotationApproval: usual.quotationApproval });

  await clearAll();
  const won = await qt.acceptQuotation(both.id, qt.acceptSchema.parse({ customerPoNo: "PO-N", deliveryDate: day(-1) }), gm);
  assert.match((await inbox(bm))[0], /^New order/);
  assert.match((await inbox(seller))[0], /^New order/);
  assert.deepEqual([(await inbox(gm)).length, (await inbox(accountant)).length, (await inbox(buyer)).length], [0, 0, 0]);
  await ord.releaseOrder(won.id, { note: null }, bm);
  assert.match((await inbox(buyer))[0], /is released$/);
  const wonLine = (await ord.getOrder(won.id)).items[0];
  await stk.createAdjustment(stk.adjustmentSchema.parse({ kind: "ADJUST", date: today, productId: mug.id, warehouseId: wh.id, qty: 10, unitCost: 100, reason: "Stock" }), actor);
  await addDueNotices(seller);
  await addDueNotices(seller);
  const reminders = await prisma.notification.findMany({ where: { userId: seller.id, type: "REMINDER" } });
  assert.deepEqual(reminders.map((r) => r.title), ["1 delivery is due, 1 late"]);
  ok("new order tells sales and managers, not the person who did it; purchasing hears when it is released; a late delivery is reminded once a day");
  await ord.createDelivery(won.id, ord.deliverySchema.parse({ date: today, warehouseId: wh.id, items: [{ orderItemId: wonLine.id, qty: 10 }] }), buyer);
  assert.match((await inbox(accountant))[0], /delivered/);
  const wonInv = await ord.createInvoice(won.id, ord.invoiceSchema.parse({ date: today, items: [{ orderItemId: wonLine.id, qty: 10 }] }), accountant);
  await fin.createReceipt(fin.receiptSchema.parse({ customerId: customer.id, date: today, amount: Number(wonInv.total), method: "BANK", allocations: [{ invoiceId: wonInv.id, amount: Number(wonInv.total) }] }), accountant);
  assert.match((await inbox(seller)).at(-1)!, /paid BDT 1,020.00/);
  const before = await listNotifications(seller, 50);
  await markRead(gm, before.items[0].id);
  assert.equal((await listNotifications(seller, 50)).unread, before.unread);
  await markRead(seller, before.items[0].id);
  assert.equal((await listNotifications(seller, 50)).unread, before.unread - 1);
  ok("delivery tells accounts, payment tells sales; people can only mark their own notifications");

  // ── Ledger integrity
  const tb = await fin.trialBalance({ from: new Date("2000-01-01"), to: new Date(today) });
    const lines = await prisma.journalLine.aggregate({ _sum: { debit: true, credit: true } });
  assert.equal(Number(lines._sum.debit), Number(lines._sum.credit));
  void tb;
  ok(`ledger balanced: Dr ${Number(lines._sum.debit).toFixed(2)} = Cr ${Number(lines._sum.credit).toFixed(2)}`);

  const bs = await fin.balanceSheet(new Date(today));
  assert.equal(bs.totalAssets, Math.round((bs.totalLiabilities + bs.totalEquity) * 100) / 100);
  ok(`balance sheet: assets ${bs.totalAssets} = liabilities ${bs.totalLiabilities} + equity ${bs.totalEquity}`);

  // ── Profit and redaction
  order = await ord.getOrder(order.id);
  const p = order.profit.order;
  assert.equal(p.revenue, 35200); // 36,000 invoiced − 800 credited
  assert.equal(p.grossProfit, Math.round((p.revenue - p.cogs) * 100) / 100);
  ok(`order profit: revenue ${p.revenue}, COGS ${p.cogs}, gross ${p.grossProfit}, contribution ${p.contribution}`);
  const salesView = forOrderViewer(order, sales) as Record<string, unknown>;
  assert.equal(salesView.profit, undefined);
  ok("Sales role sees the order without cost or profit (server-side redaction)");
  await rejects("close needs a reason while items are pending", () => ord.setOrderStatus(order.id, ord.orderStatusSchema.parse({ status: "CLOSED" }), actor), /reason|pending|open/i);
  ok(`close checks: ${order.closeChecks.join(" | ")}`);

  // ── Inquiry results, daily report, targets, customer PO and expected payment
  assert.equal(lostReasonOf("Price too high: 5% above"), "Price too high");
  assert.equal(lostReasonOf("Payment terms"), "Payment terms");
  assert.equal(lostReasonOf("customer wanted 90 days credit"), "Payment terms");
  assert.equal(lostReasonOf("Other: price war"), "Other");
  assert.equal(lostReasonOf(null), "No reason given");
  const results = await inquiryReport({ from: new Date("2000-01-01"), to: new Date("2100-01-01") });
  const { totals: rt } = results;
  assert.equal(rt.received, await prisma.giftInquiry.count());
  assert.equal(rt.received, rt.pending + rt.quoted + rt.won + rt.lost);
  for (const groups of [results.employees, results.customers]) assert.equal(groups.reduce((t, g) => t + g.received, 0), rt.received);
  assert.equal(results.reasons.reduce((t, r) => t + r.count, 0), rt.lost);
  ok(`inquiry results add up: ${rt.received} received, ${rt.won} won, ${rt.lost} lost`);
  const daily = await dailyReport(todayIso());
  assert.equal(daily.totals.sent, await prisma.approvalEvent.count({ where: { entityType: "GIFT_QUOTATION", action: "Sent to customer" } }));
  assert.equal(daily.totals.received, daily.totals.answered + daily.totals.pending + daily.received.filter((r) => r.status === "LOST" && r.value === null).length);
  assert.equal((await dailyReport("2001-01-01")).totals.sent, 0);
  ok(`daily report: ${daily.totals.received} received, ${daily.totals.sent} quotations sent today`);

  const po77 = await prisma.giftOrder.findFirstOrThrow({ where: { customerPoNo: "PO-ACME-77" } });
  const sibling = await prisma.giftOrder.findFirstOrThrow({ where: { customerId: po77.customerId, id: { not: po77.id }, status: { notIn: ["CLOSED", "CANCELLED"] } } });
  await rejects("the same customer PO on a second order", () => ord.updateOrder(sibling.id, ord.orderUpdateSchema.parse({ customerPoNo: "po-acme-77" })), /already on order/);
  const forecast = (await ord.getOrder(po77.id)).expected;
  assert.equal(forecast.amount, 38000); // 40,000 less 5% AIT
  assert.ok(forecast.date);
  ok("expected payment: order value less VAT and 5% AIT, with a date");

  const thisMonth = todayIso().slice(0, 7);
  await saveTarget(targetSchema.parse({ month: null, orderValue: 100000, profit: 20000 }));
  await saveTarget(targetSchema.parse({ month: thisMonth, orderValue: 50000, profit: 9000 }));
  let goals = await targetReport("OWNER");
  assert.deepEqual([goals.months[0].target.orderValue, goals.months[0].own, goals.months[1].target.orderValue], [50000, true, 100000]);
  assert.ok(goals.condition.score! >= 0 && goals.condition.score! <= 100);
  await saveTarget(targetSchema.parse({ month: thisMonth, remove: true }));
  goals = await targetReport("OWNER");
  assert.equal(goals.months[0].target.orderValue, 100000);
  const quiet = { ...(await dashboard({ from: new Date("2001-01-01"), to: new Date("2001-01-31") }, "SALES_OFFICER")), fulfilment: { withRfq: 0, direct: 0, toRelease: 0, confirmed: 0, inProcurement: 0, partiallyDelivered: 0, deliveredNotClosed: 0, lateDeliveries: 0, overduePurchaseOrders: 0, pendingApprovalPos: 0 } };
  assert.equal(conditionOf(quiet, null, { orderValue: 0, profit: 0, target: { orderValue: 0, profit: 0 }, part: 0.5 }).level, null);
  ok("targets: usual and own month; condition is not guessed without figures");

  // ── Purchase VAT, supplier quantities and samples in the price
  const costing = await inq.createInquiry(inq.inquirySchema.parse({ customerId: customer.id, date: today, items: [{ description: "Bag", qty: 100, purchaseVatPct: 15 }, { description: "Cap", qty: 10, purchaseCost: 100, purchaseVatPct: "10" }] }), actor);
  const bag = async () => (await inq.getInquiry(costing.id)).items[0];
  assert.equal(Number((await inq.getInquiry(costing.id)).items[1].vatCost), 10);
  const cheap = await inq.addOffer((await bag()).id, inq.offerSchema.parse({ supplierId: supA.id, unitPrice: 80, moq: 500 }));
  const near = await inq.addOffer((await bag()).id, inq.offerSchema.parse({ supplierId: supB.id, unitPrice: 100 }));
  const far = await inq.addOffer((await bag()).id, inq.offerSchema.parse({ supplierId: supA.id, unitPrice: 120 }));
  const pick = async (selections: { offerId: string; qty: number }[], reason: string | null = null) => inq.selectOffers((await bag()).id, { selections, reason });
  await pick([{ offerId: near.id, qty: 100 }]);
  assert.deepEqual([Number((await bag()).purchaseCost), Number((await bag()).vatCost)], [100, 15]);
  await rejects("buying below the quantity a price starts from, without a reason", () => pick([{ offerId: cheap.id, qty: 100 }]), /starts from 500/);
  ok("VAT follows the purchase price; a price for 500+ pieces does not count as the cheapest for 100");
  await pick([{ offerId: near.id, qty: 75 }, { offerId: far.id, qty: 25 }], "Two sources");
  const edited = async (qty: number) => {
    const i = await inq.getInquiry(costing.id);
    await inq.updateInquiry(costing.id, inq.inquirySchema.parse({ customerId: customer.id, date: today, ownerId: owner.id, items: i.items.map((x) => ({ id: x.id, description: x.description, qty: x.lineNo === 1 ? qty : Number(x.qty), purchaseCost: Number(x.purchaseCost), purchaseVatPct: Number(x.purchaseVatPct) })) }), actor);
    return (await bag()).offers.filter((o) => o.isSelected).map((o) => Number(o.allocatedQty));
  };
  assert.deepEqual(await edited(201), [151, 50]);
  assert.deepEqual(await edited(100), [75, 25]);
  assert.deepEqual([Number((await bag()).purchaseCost), Number((await bag()).vatCost)], [105, 15.75]);
  ok("changing the item's quantity keeps the split between suppliers and the cost in step");
  const smp = await import("@/features/gifts/server/samples");
  await smp.createSample(smp.sampleSchema.parse({ inquiryId: costing.id, supplierId: supA.id, description: "Bag sample", cost: 1317.5, requestedAt: today }), actor.id);
  await smp.createSample(smp.sampleSchema.parse({ inquiryId: costing.id, supplierId: supA.id, description: "Free for us", cost: 999, addToPrice: false, requestedAt: today }), actor.id);
  const sampled = await qt.getQuotation((await qt.createQuotationFromInquiry(costing.id, { pricingMethod: "MARKUP", pct: 0 }, actor)).id);
  // Goods 100 × 120.75 + 10 × 110 = 13,175, so the sample adds 10% to each cost.
  assert.deepEqual(sampled.items.map((i) => [Number(i.sampleCost), Number(i.unitCost), Number(i.unitPrice)]), [[12.075, 132.825, 132.82], [11, 121, 121]]);
  ok("the sample price is shared over the quotation's items; a sample kept out of the price is not");

  // ── Quotation: AIT and fixed approval stages
  await qt.updateQuotation(sampled.id, qt.quotationUpdateSchema.parse({ date: today, pricingMethod: "MARKUP", vatPct: 15, aitPct: 3, items: sampled.items.map((i) => ({ id: i.id, unitPrice: 200, description: i.description })) }));
  const taxed = (await qt.getQuotation(sampled.id)).totals;
  assert.deepEqual([taxed.net, taxed.vat, taxed.total, taxed.ait, taxed.receivable], [22000, 3300, 25300, 660, 21340]);
  await setStages({ quotationApproval: [stage("BUSINESS_MANAGER"), stage("GENERAL_MANAGER"), stage("OWNER", 5)] });
  await qt.submitQuotation(sampled.id, seller);
  assert.deepEqual(await steps(sampled.id), ["BUSINESS_MANAGER:PENDING", "GENERAL_MANAGER:PENDING"]);
  await qt.decideQuotation(sampled.id, yes, bm);
  await rejects("sending after the first of two stages", () => qt.sendQuotation(sampled.id, actor), /waiting for approval/);
  await qt.decideQuotation(sampled.id, yes, gm);
  await qt.sendQuotation(sampled.id, seller);
  ok("quotation carries VAT and AIT; a good margin still passes both approval stages");
  const taxedOrder = await qt.acceptQuotation(sampled.id, qt.acceptSchema.parse({}), seller);
  const got = await ord.getOrder(taxedOrder.id);
  assert.deepEqual([Number(got.vatPct), got.expected.aitPct, got.expected.amount, got.ownerId], [15, 3, 21340, owner.id]);
  await ord.updateOrder(taxedOrder.id, ord.orderUpdateSchema.parse({ vatPct: 10, aitPct: 5, ownerId: seller.id }));
  const changed = await ord.getOrder(taxedOrder.id);
  assert.deepEqual([changed.totals.vat, changed.expected.ait, changed.ownerName], [2200, 1100, "Seller"]);
  ok("the order takes VAT and AIT from the quotation; both and the employee can be changed on the order");

  // ── Direct order, release, advance, payment status
  const direct = (who: Actor, unitPrice: number, more = {}) => ord.createDirectOrder(ord.directOrderSchema.parse({ customerId: customer.id, date: today, vatPct: 10, items: [{ productId: mug.id, description: "Mug", qty: 100, unitPrice, unitCost: 100 }], ...more }), who);
  await rejects("the same customer PO on a direct order", () => direct(seller, 200, { customerPoNo: "PO-ACME-77" }), /already on order/);
  const thin = await direct(bm, 102);
  await rejects("releasing your own direct order", () => ord.releaseOrder(thin.id, { note: null }, bm), /someone else/);
  await rejects("general manager releasing a 2% margin", () => ord.releaseOrder(thin.id, { note: null }, gm), /Owner/);
  const walkIn = await direct(seller, 200, { customerPoNo: "PO-DIRECT" });
  await ord.releaseOrder(walkIn.id, { note: null }, bm);
  assert.deepEqual([walkIn.inquiryId, walkIn.quotationId, walkIn.ownerName], [null, null, "Seller"]);
  assert.ok((await listReminders({ days: 60, ownerId: seller.id })).deliveries.some((r) => r.recordId === walkIn.id));
  assert.deepEqual((await ord.listOrders()).filter((o) => [walkIn.id, order.id].includes(o.id)).map((o) => [o.id === walkIn.id, o.direct]), [[true, true], [false, false]]);
  const quick = await direct(actor, 200);
  await ord.releaseOrder(quick.id, { note: null }, actor);
  await ord.setOrderStatus(quick.id, ord.orderStatusSchema.parse({ status: "CANCELLED", reason: "Check only" }), actor);
  ok("the list tells orders with and without RFQ apart; the owner releases their own direct order");
  ok("a direct order needs no inquiry; its release checks the margin and a second person");

  const pay = (amount: number) => ord.receiveAdvance(walkIn.id, ord.orderAdvanceSchema.parse({ date: today, amount, method: "BANK" }), accountant);
  const billing = async () => { const { paymentStatus, paidPct, advance, outstanding, toPay } = (await ord.getOrder(walkIn.id)).billing; return [paymentStatus, paidPct, advance, outstanding, toPay]; };
  assert.deepEqual(await billing(), ["NOT_INVOICED", 0, 0, 0, 22000]);
  await pay(11000);
  assert.deepEqual(await billing(), ["PARTIALLY_PAID", 50, 11000, 0, 11000]);
  await rejects("an advance above what the order still costs", () => pay(11000.5), /still to be paid/);
  const walkLine = (await ord.getOrder(walkIn.id)).items[0];
  const billHalf = () => ord.createInvoice(walkIn.id, ord.invoiceSchema.parse({ date: today, items: [{ orderItemId: walkLine.id, qty: 50 }] }), accountant);
  const half = await billHalf();
  assert.equal(half.status, "PAID");
  assert.deepEqual(await billing(), ["PARTIALLY_PAID", 50, 0, 0, 11000]);
  ok("50% advance pays the 50% invoice by itself; the order shows 50% paid, not unpaid");
  await rejects("changing VAT after billing", () => ord.updateOrder(walkIn.id, ord.orderUpdateSchema.parse({ vatPct: 0 })), /already invoiced/);
  const { impact, cancellable } = await fin.getInvoice(half.id);
  assert.deepEqual([impact.orderTotal, impact.invoiced, impact.toInvoice, cancellable], [22000, 11000, 11000, true]);
  assert.deepEqual(impact.entry!.lines.map((l) => [l.account.code, Number(l.debit), Number(l.credit)]).sort(), [["1200", 11000, 0], ["2200", 0, 1000], ["4100", 0, 10000]]);
  await fin.cancelInvoice(half.id, "Wrong date", actor);
  assert.deepEqual(await billing(), ["PARTIALLY_PAID", 50, 11000, 0, 11000]);
  ok("invoice shows its impact; cancelling it gives the advance back to the order");
  assert.equal((await billHalf()).status, "PAID");
  assert.equal((await billHalf()).status, "UNPAID");
  await pay(11000);
  assert.deepEqual(await billing(), ["PAID", 100, 0, 0, 0]);
  ok("money received on the order pays its open invoice; the order is paid");
  const books = await prisma.journalLine.aggregate({ _sum: { debit: true, credit: true } });
  assert.equal(Number(books._sum.debit), Number(books._sum.credit));
  const advances = await prisma.journalLine.aggregate({ where: { account: { code: ACC.CUSTOMER_ADVANCES } }, _sum: { debit: true, credit: true } });
  const unused = (await fin.listReceipts()).reduce((t, r) => t + r.unapplied, 0);
  assert.equal(Math.round((Number(advances._sum.credit) - Number(advances._sum.debit)) * 100), Math.round(unused * 100));
  ok("ledger still balanced; the advances account equals the unused advances");

  // ── PO: the giver releases, then accounts, then the owner; goods and challan make the other papers
  await setStages({ poApproval: [stage("ACCOUNTS_OFFICER", null, "Accounts check"), stage("OWNER", null, "Final approval")], autoPurchase: true, autoInvoice: true, quotationApproval: [] });
  const auto = await inq.createInquiry(inq.inquirySchema.parse({ customerId: customer.id, date: today, items: [{ description: "Gift box", qty: 100 }] }), actor);
  const boxItem = (await inq.getInquiry(auto.id)).items[0];
  const [boxA, boxB] = [await inq.addOffer(boxItem.id, inq.offerSchema.parse({ supplierId: supA.id, unitPrice: 200 })), await inq.addOffer(boxItem.id, inq.offerSchema.parse({ supplierId: supB.id, unitPrice: 200 }))];
  await inq.selectOffers(boxItem.id, { selections: [{ offerId: boxA.id, qty: 60 }, { offerId: boxB.id, qty: 40 }], reason: "Two sources" });
  const boxQuote = await qt.createQuotationFromInquiry(auto.id, { pricingMethod: "MARKUP", pct: 50 }, actor);
  await qt.submitQuotation(boxQuote.id, seller);
  await qt.sendQuotation(boxQuote.id, seller);
  const boxOrder = await qt.acceptQuotation(boxQuote.id, qt.acceptSchema.parse({ customerPoNo: "PO-BOX" }), seller);
  const released = await ord.releaseOrder(boxOrder.id, { note: null }, bm);
  const boxPos = await prisma.purchaseOrder.findMany({ where: { giftOrderId: boxOrder.id }, orderBy: { no: "asc" }, include: { items: true } });
  assert.deepEqual([released.drafted.length, boxPos.map((p) => [p.supplierId, Number(p.items[0].qty), Number(p.items[0].unitCost), p.status])], [2, [[supA.id, 60, 200, "PENDING_APPROVAL"], [supB.id, 40, 200, "PENDING_APPROVAL"]]]);
  ok("releasing the order drafts one PO per chosen supplier");
  for (const p of boxPos) {
    await rejects("accounts before the release", () => pur.decidePurchaseOrder(p.id, yes, accountant), /Waiting for/);
    await pur.decidePurchaseOrder(p.id, yes, buyer);
    await rejects("the general manager in place of accounts", () => pur.decidePurchaseOrder(p.id, yes, gm), /Accounts Officer/);
    await pur.decidePurchaseOrder(p.id, yes, accountant);
    assert.equal((await pur.getPurchaseOrder(p.id)).status, "PENDING_APPROVAL");
    await pur.decidePurchaseOrder(p.id, yes, actor);
    assert.equal((await pur.getPurchaseOrder(p.id)).status, "ORDERED");
    await pur.receiveGoods(p.id, pur.receiveSchema.parse({ date: today, warehouseId: wh.id, items: [{ poItemId: p.items[0].id, qty: Number(p.items[0].qty) }] }), buyer);
  }
  ok("the giver releases the PO first, then accounts, then the owner");
  await ord.receiveAdvance(boxOrder.id, ord.orderAdvanceSchema.parse({ date: today, amount: 10000, method: "BANK" }), accountant);
  const boxLine = (await ord.getOrder(boxOrder.id)).items[0];
  await ord.createDelivery(boxOrder.id, ord.deliverySchema.parse({ date: today, warehouseId: wh.id, items: [{ orderItemId: boxLine.id, qty: 60 }] }), buyer);
  const autoInvoices = await prisma.giftInvoice.findMany({ where: { orderId: boxOrder.id } });
  assert.deepEqual(autoInvoices.map((i) => [Number(i.total), i.status]), [[18000, "PARTIALLY_PAID"]]);
  ok("a challan makes its invoice, and the advance is used on it");

  // ── Money accounts: opening, plus and minus, transfer
  const money = await import("@/features/finance/money");
  const office = await import("@/features/finance/office");
  const changes = await import("@/features/finance/payment-changes");
  const { orderResults } = await import("@/features/finance/order-results");
  const ever = { from: new Date("2000-01-01"), to: new Date(today), business: "CORPORATE_GIFTS" as const };
  const bank = await money.createMoneyAccount(money.moneyAccountSchema.parse({ name: "City Bank", opening: 300000, date: today }), actor);
  const bkash = await money.createMoneyAccount(money.moneyAccountSchema.parse({ name: "bKash 2", opening: 0, date: today }), actor);
  await rejects("two accounts with one name", () => money.createMoneyAccount(money.moneyAccountSchema.parse({ name: "city bank", date: today }), actor), /already exists/);
  const left = async (id: string) => (await money.moneyBook(ever)).accounts.find((a) => a.id === id)!.closing;
  await money.setOpeningBalance(money.openingSchema.parse({ accountId: bank.id, opening: 250000, date: today }), actor);
  assert.equal(await left(bank.id), 250000);
  const totalOf = async () => (await money.moneyBook(ever)).accounts.reduce((t, a) => t + a.closing, 0);
  const totalBefore = await totalOf();
  await money.transferMoney(money.transferSchema.parse({ fromId: bank.id, toId: bkash.id, date: today, amount: 50000 }), actor);
  assert.deepEqual([await left(bank.id), await left(bkash.id), await totalOf()], [200000, 50000, totalBefore]);
  assert.equal((await money.moneyBalances("CORPORATE_GIFTS")).get(bank.id), 200000);
  const edit = (id: string, more = {}) => money.updateMoneyAccount(id, money.moneyAccountUpdateSchema.parse({ name: "City Bank Ltd", accountNo: "0123-456", isActive: true, ...more }));
  assert.equal((await edit(bank.id)).accountNo, "0123-456");
  await rejects("closing an account with money in it", () => edit(bank.id, { isActive: false }), /still .*in this account/);
  ok("a second opening balance replaces the first; a transfer is minus here, plus there and leaves the total");

  // ── Paying a supplier too much, and correcting payments with approval
  const [boxPo] = boxPos; // 60 × 200 = 12,000
  const paySupplier = (amount: number, more = {}) => pur.createSupplierPayment(pur.supplierPaymentSchema.parse({ supplierId: supA.id, poId: boxPo.id, date: today, amount, method: "BANK", accountId: bank.id, ...more }), accountant);
  const paid = await paySupplier(10000);
  await rejects("paying more than the PO costs without a yes", () => paySupplier(5000), /already paid.*3,000\.00 of this is an extra payment/);
  const extra = await paySupplier(5000, { confirmExtra: true });
  assert.deepEqual([Number(paid.extra), Number(extra.extra), await left(bank.id)], [0, 3000, 185000]);
  ok("paying above the cost warns first; confirmed, the extra is recorded and leaves the chosen account");
  const correct = (kind: "SUPPLIER_PAYMENT" | "CUSTOMER_RECEIPT", id: string, amount: number, accountId = bank.id) => changes.requestPaymentChange(kind, id, changes.paymentChangeSchema.parse({ date: today, amount, method: "BANK", accountId, reason: "Typing error" }), accountant);
  assert.equal((await correct("SUPPLIER_PAYMENT", extra.id, 2000, bkash.id)).status, "PENDING");
  assert.equal(await left(bank.id), 185000);
  await rejects("a second change while one waits", () => correct("SUPPLIER_PAYMENT", extra.id, 1000), /already waiting/);
  await rejects("approving your own change", () => changes.decidePaymentChange("SUPPLIER_PAYMENT", extra.id, yes, accountant), /Waiting for|someone else/);
  await changes.decidePaymentChange("SUPPLIER_PAYMENT", extra.id, yes, gm);
  assert.deepEqual([await left(bank.id), await left(bkash.id), Number((await pur.getSupplierPayment(extra.id)).extra)], [190000, 48000, 0]);
  await correct("SUPPLIER_PAYMENT", extra.id, 1500, bkash.id);
  await changes.decidePaymentChange("SUPPLIER_PAYMENT", extra.id, { approve: false, reason: "First was right" }, gm);
  assert.equal(await left(bkash.id), 48000);
  ok("a corrected payment changes the accounts only after approval; a rejected one changes nothing");

  const boxInvoice = autoInvoices[0];
  const got2 = await fin.createReceipt(fin.receiptSchema.parse({ customerId: customer.id, date: today, amount: 9000, method: "BANK", accountId: bank.id, allocations: [{ invoiceId: boxInvoice.id, amount: 8000 }] }), accountant);
  assert.deepEqual([await left(bank.id), (await fin.getInvoice(boxInvoice.id)).status], [199000, "PAID"]);
  await correct("CUSTOMER_RECEIPT", got2.id, 5000);
  await changes.decidePaymentChange("CUSTOMER_RECEIPT", got2.id, yes, gm);
  assert.deepEqual([await left(bank.id), (await fin.getInvoice(boxInvoice.id)).outstanding], [195000, 3000]);
  ok("a receipt of any amount is saved, the rest is an advance; corrected to less, the invoice is open again");

  // ── Costs with own names, office cost on the goods, order results = balance sheet
  const cost = (type: string, amount: number, more = {}) => ord.addOrderExpense(boxOrder.id, ord.expenseSchema.parse({ date: today, type, amount, paidFrom: "BANK", accountId: bkash.id, ...more }), accountant);
  const boxCarton = await masters.createProduct(masters.productSchema.parse({ name: "Carton", category: "Packaging" }));
  await cost("CARTON", 600, { productId: boxCarton.id, warehouseId: (await prisma.warehouse.findFirstOrThrow()).id, boughtQty: 100, usedQty: 100 });
  await cost("Night guard", 400, { isDirect: true });
  assert.equal(await left(bkash.id), 47000);
  const rent = await office.createOfficeExpense(office.officeExpenseSchema.parse({ date: today, category: "Office rent", amount: 6000, method: "BANK", accountId: bank.id }), actor);
  const wrong = await office.createOfficeExpense(office.officeExpenseSchema.parse({ date: today, category: "Tea", amount: 999, method: "BANK", accountId: bank.id }), actor);
  await office.cancelOfficeExpense(wrong.id, "Twice", actor);
  assert.equal(await left(bank.id), 189000);
  const sheet = await fin.balanceSheet(ever.to, "CORPORATE_GIFTS");
  const perOrder = await orderResults(ever.to, "CORPORATE_GIFTS");
  const cents = (v: number) => Math.round(v * 100);
  const profitLine = sheet.equity.find((l) => /profit/i.test(l.name))!;
  assert.equal(cents(perOrder.total), cents(profitLine.amount));
  const boxRow = perOrder.rows.find((r) => r.id === boxOrder.id)!;
  assert.deepEqual([boxRow.sales, boxRow.goods, boxRow.direct, boxRow.profit], [18000, 12000, 1000, 5000]);
  assert.equal(cents(perOrder.rows.reduce((t, r) => t + r.overhead, 0)), cents(Number(rent.amount)));
  const boxProfit = (await ord.getOrder(boxOrder.id)).profit.order;
  assert.deepEqual([boxProfit.contribution, boxProfit.overhead, boxProfit.netProfit], [5000, boxRow.overhead, boxRow.net]);
  ok("own cost types; office rent is shared over the month's orders; the orders' results add up to the balance sheet");

  const everything = await money.allTransactions(ever);
  const book = await money.moneyBook(ever);
  assert.equal(cents(everything.reduce((t, r) => t + r.money, 0)), cents(book.accounts.reduce((t, a) => t + a.closing, 0)));
  assert.equal(cents(book.rows.at(-1)!.total), cents(book.accounts.reduce((t, a) => t + a.closing, 0)));
  const cashInSheet = sheet.assets.filter((l) => l.code.startsWith("11")).reduce((t, l) => t + l.amount, 0);
  assert.equal(cents(cashInSheet), cents(book.accounts.reduce((t, a) => t + a.closing, 0)));
  ok("all transactions, the accounts page and the balance sheet show the same money");

  const { customerReport } = await import("@/features/gifts/server/customer-report");
  const whole = await customerReport(customer.id, actor);
  assert.equal(whole.orders.length, await prisma.giftOrder.count({ where: { customerId: customer.id } }));
  assert.equal(cents(whole.totals.received!), cents(Number((await prisma.customerReceipt.aggregate({ where: { customerId: customer.id }, _sum: { amount: true } }))._sum.amount)));
  assert.deepEqual([(await customerReport(customer.id, seller)).totals.profit, (await customerReport(customer.id, buyer)).receipts], [null, null]);
  ok("the customer report has every order and payment; profit and payments only for those who may see them");

  // ── Each business sees only its own records
  const all = { from: new Date("2000-01-01"), to: new Date(today) };
  const board = () => dashboard(all, "OWNER");
  const seen = async (business: Business) =>
    JSON.stringify(await Promise.all([pur.listPurchaseOrders(business), pur.listGoodsReceipts(business), pur.listSupplierPayments(business), fin.listReceipts(business), fin.listJournals({ ...all, business }), fin.listAccounts(business), fin.trialBalance({ ...all, business }), fin.balanceSheet(all.to, business), fin.cashFlow({ ...all, business }), fin.receivableAging(all.to, business), fin.payableAging(all.to, business)]));
  const [giftsBefore, boardBefore] = [await seen("CORPORATE_GIFTS"), JSON.stringify(await board())];
  assert.ok((await pur.listPurchaseOrders("CORPORATE_GIFTS")).length > 0);
  assert.equal((await pur.listPurchaseOrders("INDENTING")).length + (await pur.listGoodsReceipts("INDENTING")).length + (await fin.listReceipts("INDENTING")).length + (await fin.listJournals({ ...all, business: "INDENTING" })).length, 0);
  const assetsBefore = (await fin.balanceSheet(all.to)).totalAssets;
  const cash = await prisma.account.findFirstOrThrow({ where: { code: ACC.CASH } });
  const capital = await prisma.account.findFirstOrThrow({ where: { type: "EQUITY", isGroup: false } });
  await fin.createManualJournal(fin.manualJournalSchema.parse({ date: today, business: "INDENTING", memo: "Opening cash", lines: [{ account: cash.code, debit: 777 }, { account: capital.code, credit: 777 }] }), actor);
  assert.equal(await seen("CORPORATE_GIFTS"), giftsBefore);
  assert.equal(JSON.stringify(await board()), boardBefore);
  assert.equal((await fin.balanceSheet(all.to, "INDENTING")).totalAssets, 777);
  assert.equal((await fin.accountLedger(cash.id, { ...all, business: "INDENTING" })).closing, 777);
  assert.equal((await fin.balanceSheet(all.to)).totalAssets, Math.round((assetsBefore + 777) * 100) / 100);
  assert.equal(businessFromCookies("a=1; pl_business=INDENTING"), "INDENTING");
  assert.equal(businessFromCookies("pl_business=nonsense"), "CORPORATE_GIFTS");
  ok("businesses are kept apart: another business's entry changes nothing in Corporate Gifts, and the group total has both");

  // ── Our own companies: the one chosen goes through to every document
  const companies = await import("@/features/masters/companies");
  const [main, exim] = [await prisma.company.findFirstOrThrow({ where: { isDefault: true } }), await prisma.company.findFirstOrThrow({ where: { name: "Exim Hut" } })];
  assert.equal(await prisma.giftOrder.count({ where: { companyId: { not: main.id } } }), 0);
  const made = await companies.createCompany(companies.companyRecordSchema.parse({ name: "Hut International" }));
  assert.equal(made.code, "HI2");
  await rejects("the same company twice", () => companies.createCompany(companies.companyRecordSchema.parse({ name: "exim hut" })), /already exists/);
  await rejects("the main company cannot be switched off", () => companies.updateCompany(main.id, companies.companyRecordSchema.parse({ name: main.name, isActive: false })), /main company/);
  await setStages({ quotationApproval: [], poApproval: [], autoPurchase: true, autoInvoice: true });
  const buyerCo = await masters.createCustomer(masters.customerSchema.parse({ name: "Company Test Buyer" }));
  const rfq = { customerId: buyerCo.id, date: today, items: [{ description: "Company test mug", qty: 10 }] };
  const ask = await inq.createInquiry(inq.inquirySchema.parse({ ...rfq, companyId: made.id }), actor);
  const askItem = (await inq.getInquiry(ask.id)).items[0];
  const askOffer = await inq.addOffer(askItem.id, inq.offerSchema.parse({ supplierId: supA.id, unitPrice: 100 }));
  await inq.selectOffers(askItem.id, { selections: [{ offerId: askOffer.id, qty: 10 }], reason: null });
  const coQuote = await qt.createQuotationFromInquiry(ask.id, { pricingMethod: "MARGIN", pct: 50 }, actor);
  await inq.updateInquiry(ask.id, inq.inquirySchema.parse({ ...rfq, companyId: exim.id, items: [{ ...rfq.items[0], id: askItem.id }] }), actor);
  const coDraft = await qt.getQuotation(coQuote.id);
  assert.deepEqual([coDraft.company.name, coDraft.terms!.includes('"{company}"')], ["Exim Hut", true]);
  await qt.submitQuotation(coQuote.id, actor);
  await qt.sendQuotation(coQuote.id, actor);
  const coOrder = await qt.acceptQuotation(coQuote.id, qt.acceptSchema.parse({}), actor);
  const moveTo = (companyId: string) => ord.updateOrder(coOrder.id, ord.orderUpdateSchema.parse({ companyId }));
  await moveTo(made.id);
  await moveTo(exim.id);
  await ord.releaseOrder(coOrder.id, { note: null }, actor);
  const coPo = await prisma.purchaseOrder.findFirstOrThrow({ where: { giftOrderId: coOrder.id }, include: { items: true } });
  assert.equal(coPo.companyId, exim.id);
  await rejects("changing the company once a PO is made", () => moveTo(main.id), /in the name of Exim Hut/);
  await pur.decidePurchaseOrder(coPo.id, pur.poDecisionSchema.parse({ approve: true }), actor);
  await pur.receiveGoods(coPo.id, pur.receiveSchema.parse({ date: today, warehouseId: wh.id, items: [{ poItemId: coPo.items[0].id, qty: 10 }] }), actor);
  const coLine = (await ord.getOrder(coOrder.id)).items[0];
  const coChallan = await ord.createDelivery(coOrder.id, ord.deliverySchema.parse({ date: today, warehouseId: wh.id, items: [{ orderItemId: coLine.id, qty: 10 }] }), actor);
  const coInvoice = await fin.getInvoice(coChallan.invoice!.id);
  assert.deepEqual([coInvoice.company.name, (await ord.getDelivery(coChallan.id)).order.company.name], ["Exim Hut", "Exim Hut"]);
  ok("inquiry → quotation → order → PO → challan → invoice are all in the name of the chosen company");

  const payTo = (body: object) => fin.createReceipt(fin.receiptSchema.parse({ customerId: buyerCo.id, date: today, method: "BANK", amount: 500, ...body }), actor);
  const owed = async (companyId?: string) => (await fin.receivableAging(all.to, "CORPORATE_GIFTS", companyId)).rows.find((r) => r.id === buyerCo.id);
  assert.deepEqual([(await owed(exim.id))?.total, await owed(main.id)], [2000, undefined]);
  await rejects("a receipt of one company for the invoice of another", () => payTo({ companyId: main.id, allocations: [{ invoiceId: coInvoice.id, amount: 500 }] }), /different companies/);
  const mainAdvance = await payTo({ companyId: main.id });
  await rejects("an advance of one company on the invoice of another", () => fin.applyAdvance({ receiptId: mainAdvance.id, invoiceId: coInvoice.id, amount: 500, date: new Date(today) }, actor), /different companies/);
  assert.equal((await fin.getReceipt((await payTo({ allocations: [{ invoiceId: coInvoice.id, amount: 500 }] })).id)).company.name, "Exim Hut");
  assert.deepEqual([(await owed(exim.id))?.total, (await owed(main.id))?.advance, (await owed())?.total, (await owed())?.advance], [1500, 500, 1500, 500]);
  const byCompany = (await ord.listOrders()).filter((o) => o.company.id === exim.id);
  assert.deepEqual([byCompany.length, byCompany[0].profit.revenue, byCompany[0].profit.grossProfit], [1, 2000, 1000]);
  const stockPo = await pur.createPurchaseOrder(pur.poSchema.parse({ supplierId: supA.id, companyId: made.id, date: today, items: [{ productId: coLine.productId, description: "x", qty: 1, unitCost: 1 }] }), actor);
  assert.equal((await pur.getPurchaseOrder(stockPo.id)).company.id, made.id);
  await companies.updateCompany(made.id, companies.companyRecordSchema.parse({ name: made.name, isActive: false }));
  await rejects("ordering by an inactive company", () => inq.createInquiry(inq.inquirySchema.parse({ ...rfq, companyId: made.id }), actor), /not active/);
  ok("receipts, receivables and profit are kept apart per company");

  const asSold = await ord.getOrder(coOrder.id);
  const asShown = forOrderViewer(asSold, { ...actor, role: "SALES_OFFICER" });
  assert.deepEqual([String(asShown.vatPct), String(asShown.items[0].qty), "profit" in asShown], [String(asSold.vatPct), String(asSold.items[0].qty), false]);
  ok("a sales officer sees the VAT and quantities of an order as numbers, without its profit");

  // ── Samples: their cost is recorded once, whenever the inquiry ends
  await setStages({ quotationApproval: [] });
  const sampleInquiry = () => inq.createInquiry(inq.inquirySchema.parse({ customerId: customer.id, date: today, items: [{ description: "Sampled mug", qty: 100, purchaseCost: 100 }] }), actor);
  const askSample = (inquiryId: string, more = {}) => smp.createSample(smp.sampleSchema.parse({ inquiryId, supplierId: supA.id, description: "Mug sample", cost: 1000, requestedAt: today, ...more }), actor.id);
  const moveSample = (id: string, status: string, more = {}) => smp.updateSample(id, smp.sampleUpdateSchema.parse({ status, date: today, ...more }), actor.id);
  const samplePosted = async (id: string) => (await prisma.journalLine.findMany({ where: { entry: { sourceId: id }, debit: { gt: 0 } } })).map((l) => Number(l.debit));
  const quoteOf = async (inquiryId: string) => qt.getQuotation((await qt.createQuotationFromInquiry(inquiryId, { pricingMethod: "MARKUP", pct: 25 }, actor)).id);

  const wonInquiry = await sampleInquiry();
  const lateSample = await askSample(wonInquiry.id);
  const wonQuote = await quoteOf(wonInquiry.id);
  assert.equal(wonQuote.sampleChange, null);
  await qt.submitQuotation(wonQuote.id, actor);
  await qt.sendQuotation(wonQuote.id, actor);
  const wonOrder = await qt.acceptQuotation(wonQuote.id, qt.acceptSchema.parse({}), actor);
  assert.equal((await ord.getOrder(wonOrder.id)).profit.order.sampleCost, 0);
  await moveSample(lateSample.id, "RECEIVED");
  await moveSample(lateSample.id, "REJECTED");
  assert.deepEqual([await samplePosted(lateSample.id), (await ord.getOrder(wonOrder.id)).profit.order.sampleCost], [[1000], 1000]);
  ok("a sample received after the order is won is posted once and charged to the order; rejecting it later keeps the cost");

  const draftInquiry = await sampleInquiry();
  const oldDraft = await quoteOf(draftInquiry.id);
  const newSample = await askSample(draftInquiry.id);
  await moveSample(newSample.id, "APPROVED", { cost: 1500 });
  assert.deepEqual((await qt.getQuotation(oldDraft.id)).sampleChange, { included: 0, now: 1500 });
  assert.equal((await quoteOf(draftInquiry.id)).sampleChange, null);
  ok("a draft tells that the sample price changed after it was made; a new quotation has the new price");

  const refusedInquiry = await sampleInquiry();
  const refused = await askSample(refusedInquiry.id);
  const refusedNow = await moveSample(refused.id, "REJECTED", { addToPrice: true });
  assert.deepEqual([Number(refusedNow.cost), refusedNow.addToPrice, await samplePosted(refused.id), Number((await quoteOf(refusedInquiry.id)).items[0].sampleCost)], [0, false, [], 0]);
  ok("a sample rejected before it was received costs nothing and is not in the price");

  const noSupplier = await askSample(refusedInquiry.id, { supplierId: null, cost: 0 });
  await rejects("a sample cost without a supplier to pay", () => moveSample(noSupplier.id, "RECEIVED", { cost: 500 }), /Set the supplier/);
  const supplied = await moveSample(noSupplier.id, "RECEIVED", { cost: 500, supplierId: supB.id });
  await moveSample(noSupplier.id, "APPROVED", { supplierId: supA.id });
  const payable = await prisma.journalLine.findFirstOrThrow({ where: { entry: { sourceId: noSupplier.id }, credit: { gt: 0 } } });
  assert.deepEqual([supplied.supplierId, payable.partyId, (await prisma.giftSample.findUniqueOrThrow({ where: { id: noSupplier.id } })).supplierId], [supB.id, supB.id, supB.id]);
  ok("the supplier of a sample can be set when it is received, and is locked once the cost is posted");

  console.log(`\nAll ${step} checks passed.`);
  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error("\nFAILED:", error);
  process.exit(1);
});
