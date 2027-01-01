/**
 * One imported order from the inquiry to the closing, against an EMPTY, throwaway database (never
 * Neon): supplier number series, import costs in the offer, the default markup, VAT on the PDF,
 * goods and cartons into stock, the bill and its submission, search by PO and the order report.
 *
 *   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55433/postgres?sslmode=disable npm run check:import-bill
 */
import "dotenv/config";
import assert from "node:assert/strict";
import { seed } from "../prisma/seed";
import { getCompany, getGiftsSettings, giftsSettingsSchema, saveSettings } from "@/features/admin/settings";
import * as bills from "@/features/finance/bills";
import * as money from "@/features/finance/money";
import * as fin from "@/features/finance/server";
import * as inq from "@/features/gifts/server/inquiries";
import { orderReport } from "@/features/gifts/server/order-report";
import * as ord from "@/features/gifts/server/orders";
import * as qt from "@/features/gifts/server/quotations";
import { listReminders } from "@/features/gifts/server/reminders";
import * as stk from "@/features/inventory/server";
import * as masters from "@/features/masters/server";
import * as pur from "@/features/purchase/server";
import { ACC } from "@/lib/accounting";
import type { Actor } from "@/lib/auth/actor";
import { type ImportCosts, importCostLines, landedPrice, supplierPrice } from "@/lib/import-costs";
import { poNumbers } from "@/lib/po-numbers";
import { db } from "@/lib/prisma/client";
import { todayIso } from "@/lib/validation";

const today = todayIso();
const day = (n: number) => new Date(Date.parse(today) + n * 86_400_000).toISOString().slice(0, 10);
let step = 0;
const ok = (label: string) => console.log(`  ✓ ${++step}. ${label}`);
async function rejects(label: string, fn: () => Promise<unknown>, pattern: RegExp) {
  await assert.rejects(fn, (e: Error) => pattern.test(e.message) || (console.error(e.message), false), label);
  ok(`refused: ${label}`);
}

/** All debits of the books equal all credits. */
async function booksBalance() {
  const { _sum } = await db().journalLine.aggregate({ _sum: { debit: true, credit: true } });
  return Number(_sum.debit) === Number(_sum.credit);
}

async function main() {
  if (/neon\.tech/.test(process.env.DATABASE_URL ?? "")) throw new Error("import-bill-check writes test data; point DATABASE_URL at a throwaway database, not Neon.");
  const prisma = db();
  if ((await prisma.giftInquiry.count()) > 0) throw new Error("Database is not empty; use a fresh one.");
  await seed(prisma, { phone: "01700000000", password: "Check@12345" });
  await prisma.account.updateMany({ where: { code: { in: [ACC.CASH, ACC.BANK] } }, data: { allowOverdraft: true } });
  const user = await prisma.user.findFirstOrThrow({ where: { role: "OWNER" } });
  const actor: Actor = { id: user.id, name: user.name, role: "OWNER" };
  const settings = await getGiftsSettings();
  assert.deepEqual([settings.defaultPricingMethod, settings.defaultMarginPct], ["MARKUP", 20]);
  ok("a new price starts from 20% markup");
  await saveSettings({ company: await getCompany(), gifts: giftsSettingsSchema.parse({ ...settings, quotationApproval: [], poApproval: [], paymentApproval: [], autoPurchase: false, autoInvoice: false }) });
  const wh = await prisma.warehouse.findFirstOrThrow();
  const bank = await prisma.account.findFirstOrThrow({ where: { code: ACC.BANK } });
  const customer = await masters.createCustomer(masters.customerSchema.parse({ name: "Customer", creditDays: 30 }));

  // ── Supplier numbers
  const supplier = (name: string, more = {}) => masters.createSupplier(masters.supplierSchema.parse({ name, ...more }));
  const [local, abroad, local2, abroad2] = [await supplier("Dhaka Gifts"), await supplier("Shenzhen Promo", { type: "IMPORTED", country: "China" }), await supplier("Old Town"), await supplier("Delhi Steel", { type: "IMPORTED" })];
  assert.deepEqual([local.code, local2.code, abroad.code, abroad2.code], ["10001", "10002", "20001", "20002"]);
  ok("local suppliers count from 10001, imported ones from 20001");
  const old = await prisma.supplier.update({ where: { id: local2.id }, data: { code: "200009" } });
  const change = (more: object) => masters.updateSupplier(old.id, masters.supplierUpdateSchema.parse({ name: old.name, ...more }));
  assert.deepEqual([(await change({})).code, (await change({ type: "IMPORTED", newNumber: true })).code, (await change({ newNumber: true })).code], ["200009", "20003", "20003"]);
  ok("a supplier keeps the old number until a new one of its series is asked for");

  // ── Offer with import costs: 2 USD × 120 = 240; freight 25 USD × 120 / 100 = 30; duty 10% of 270 = 27
  const inquiry = await inq.createInquiry(inq.inquirySchema.parse({ customerId: customer.id, date: day(-20), items: [{ description: "Steel bottle", qty: 100 }] }), actor);
  const item = (await inq.getInquiry(inquiry.id)).items[0];
  const importCosts = { qty: 100, lines: [{ id: "freight", value: 25, basis: "TOTAL", usdRate: 120 }, { id: "duty", value: 10, basis: "PERCENT" }, { id: "other", value: 0, basis: "TOTAL" }] };
  const offer = (supplierId: string, more = {}) => inq.addOffer(item.id, inq.offerSchema.parse({ supplierId, offerDate: day(-19), unitPrice: 2, currency: "USD", exchangeRate: 120, importCosts, ...more }));
  const [chosen, fromLocal] = [await offer(abroad.id), await offer(local.id, { unitPrice: 310, currency: "BDT", exchangeRate: 1 })];
  assert.deepEqual([supplierPrice(chosen), Number(chosen.importCost), landedPrice(chosen), Number(fromLocal.importCost), landedPrice(fromLocal)], [240, 57, 297, 0, 310]);
  ok("freight and duty raise the imported offer from 240 to 297 per piece; a local offer has none");
  // Printing 2,000 / 100 = 20, branding 5, packaging 1% of the price, transport 500 / 100 = 5
  const extras = { qty: 100, lines: [{ id: "printing", value: 2000, basis: "TOTAL" }, { id: "branding", value: 5, basis: "UNIT" }, { id: "packaging", value: 1, basis: "PERCENT" }, { id: "transport", value: 500, basis: "TOTAL" }, { id: "freight", value: 0.25, basis: "UNIT", usdRate: 120 }] };
  const [localPlus, abroadPlus] = [await offer(local.id, { unitPrice: 300, currency: "BDT", exchangeRate: 1, importCosts: extras }), await offer(abroad.id, { importCosts: extras })];
  assert.deepEqual([landedPrice(localPlus), landedPrice(abroadPlus)], [333, 302.4]);
  assert.deepEqual([localPlus, abroadPlus].map((o) => importCostLines(o.importCosts as unknown as ImportCosts, supplierPrice(o)).map((l) => l.expense)), [["PRINTING", "BRANDING", "PACKAGING", "TRANSPORT"], ["FREIGHT", "PRINTING", "BRANDING", "PACKAGING", "TRANSPORT"]]);
  ok("printing, branding, packaging and transport raise the offer of every supplier; freight only that of an imported one");
  for (const freight of [{ basis: "UNIT" }, { basis: "PERCENT", usdRate: 120 }]) assert.throws(() => inq.offerSchema.parse({ supplierId: abroad.id, unitPrice: 2, importCosts: { qty: 100, lines: [{ id: "freight", value: 3, ...freight }] } }), /freight in USD/);
  ok("freight is typed in USD and needs the rate of the day");
  const all = importCostLines({ qty: 10, lines: [{ id: "freight", value: 10, basis: "UNIT" }, { id: "insurance", value: 1, basis: "PERCENT" }, { id: "duty", value: 25, basis: "PERCENT" }, { id: "vat", value: 15, basis: "PERCENT" }, { id: "tax", value: 5, basis: "PERCENT" }, { id: "clearing", value: 50, basis: "TOTAL" }] }, 100);
  assert.deepEqual(all.map((l) => [l.id, l.perUnit]), [["freight", 10], ["insurance", 1], ["duty", 27.75], ["vat", 20.8125], ["tax", 5.55], ["clearing", 5]]);
  ok("percentages follow customs: duty and advance tax on goods + freight + insurance, VAT also on the duty");
  await inq.selectOffers(item.id, { selections: [{ offerId: chosen.id, qty: 100 }], reason: null });
  assert.equal(Number((await inq.getInquiry(inquiry.id)).items[0].purchaseCost), 297);

  // ── Quotation: 297 + 20% = 356.40
  const made = await qt.createQuotationFromInquiry(inquiry.id, { pricingMethod: settings.defaultPricingMethod, pct: settings.defaultMarginPct }, actor);
  const line = (await qt.getQuotation(made.id)).items[0];
  assert.deepEqual([Number(line.unitCost), Number(line.unitPrice)], [297, 356.4]);
  await qt.updateQuotation(made.id, qt.quotationUpdateSchema.parse({ date: day(-18), pricingMethod: "MARKUP", vatPct: 10, items: [{ id: line.id, unitPrice: 360, description: line.description }] }));
  await qt.submitQuotation(made.id, actor);
  await qt.sendQuotation(made.id, actor);
  const before = await qt.getQuotation(made.id);
  await qt.setQuotationPrint(made.id, { showVat: false });
  const after = await qt.getQuotation(made.id);
  assert.deepEqual([before.showVat, after.showVat, Number(after.vatPct), after.totals.total], [true, false, 10, before.totals.total]);
  ok("the quotation takes the landed cost; VAT can be left off the PDF after sending, the agreed total stays");
  const revised = await qt.reviseQuotation(made.id, actor);
  assert.equal((await qt.getQuotation(revised.id)).showVat, false);
  await qt.submitQuotation(revised.id, actor);
  await qt.sendQuotation(revised.id, actor);
  const { id: orderId } = await qt.acceptQuotation(revised.id, qt.acceptSchema.parse({ customerPoNo: "PO-IMP-1", customerPoDate: today }), actor);
  assert.equal((await ord.getOrder(orderId)).totals.total, 39600);
  ok("a revision keeps the choice; the order is 36,000 + 10% VAT either way");

  // ── Purchase: the supplier gets 240, the import costs are paid to others
  await ord.releaseOrder(orderId, { note: null }, actor);
  const orderLine = (await ord.getOrder(orderId)).items[0];
  const suggested = (await ord.purchasePlan(orderId, wh.id))[0];
  assert.equal(JSON.stringify(suggested).includes("297"), false);
  const po = await ord.createOrderPurchase(orderId, ord.orderPoSchema.parse({ supplierId: abroad.id, date: today, items: [{ orderItemId: orderLine.id, qty: 100, unitCost: 240 }] }), actor);
  const plan = async () => (await ord.getOrder(orderId)).importPlan.map((p) => [p.type, p.planned, p.recorded]);
  assert.deepEqual(await plan(), [["FREIGHT", 3000, 0], ["CUSTOMS", 2700, 0]]);
  await ord.addOrderExpense(orderId, ord.expenseSchema.parse({ date: today, type: "FREIGHT", amount: 3200, paidFrom: "BANK", accountId: bank.id }), actor);
  assert.deepEqual(await plan(), [["FREIGHT", 3000, 3200], ["CUSTOMS", 2700, 0]]);
  ok("the purchase order is made at the supplier's price; planned import costs stand next to the recorded ones");

  // ── Stock
  const stockOf = async (productId: string) => { const s = (await stk.stockSummary()).find((r) => r.product.id === productId); return [s?.qty ?? 0, s?.value ?? 0]; };
  await pur.receiveGoods(po.id, pur.receiveSchema.parse({ date: today, warehouseId: wh.id, items: [{ poItemId: (await pur.getPurchaseOrder(po.id)).items[0].id, qty: 100 }] }), actor);
  assert.deepEqual(await stockOf(orderLine.productId), [100, 24000]);
  const carton = await masters.createProduct(masters.productSchema.parse({ name: "Carton", category: "Packaging" }));
  const stockPo = await pur.createPurchaseOrder(pur.poSchema.parse({ supplierId: local.id, date: today, items: [{ productId: carton.id, description: "Carton", qty: 50, unitCost: 10 }] }), actor);
  await pur.receiveGoods(stockPo.id, pur.receiveSchema.parse({ date: today, warehouseId: wh.id, items: [{ poItemId: (await pur.getPurchaseOrder(stockPo.id)).items[0].id, qty: 50 }] }), actor);
  assert.deepEqual(await stockOf(carton.id), [50, 500]);
  await ord.addOrderExpense(orderId, ord.expenseSchema.parse({ date: today, type: "CARTON", productId: carton.id, warehouseId: wh.id, paidFrom: "BANK", accountId: bank.id, amount: 300, boughtQty: 30, usedQty: 20 }), actor);
  assert.deepEqual(await stockOf(carton.id), [60, 600]);
  ok("goods received and cartons bought are in stock, by purchase order and by order cost; only the used ones leave it");

  // ── Invoice and bill
  await ord.createDelivery(orderId, ord.deliverySchema.parse({ date: today, warehouseId: wh.id, items: [{ orderItemId: orderLine.id, qty: 100 }] }), actor);
  const invoice = await ord.createInvoice(orderId, ord.invoiceSchema.parse({ date: day(-3), items: [{ orderItemId: orderLine.id, qty: 100 }] }), actor);
  const entries = await prisma.journalEntry.count();
  const toSubmit = async () => (await listReminders({ days: 7 })).bills.filter((b) => b.recordId === invoice.id).length;
  const submit = (more = {}) => bills.submitBill(invoice.id, bills.billSubmitSchema.parse({ date: day(-1), method: "BY_HAND", submittedBy: "Karim", receivedBy: "Ms. Rahman", reference: "R-5", dueDate: day(29), ...more }), actor);
  const prepare = (date: string) => bills.prepareBill(invoice.id, bills.billSchema.parse({ date, attention: "Accounts" }), actor);
  assert.equal(await toSubmit(), 1);
  await rejects("submitting before the bill is made", () => submit(), /Make the bill first/);
  await rejects("a bill older than its invoice", () => prepare(day(-4)), /older than its invoice/);
  const bill = await prepare(day(-3));
  assert.equal((await prepare(day(-2))).billNo, bill.billNo);
  await rejects("submitting before the date of the bill", () => submit({ date: day(-3) }), /before its date/);
  await rejects("submitting in the future", () => submit({ date: day(1) }), /in the future/);
  const sent = await submit();
  assert.deepEqual([sent.billSubmittedAt?.toISOString().slice(0, 10), sent.dueDate?.toISOString().slice(0, 10), sent.billReceivedBy, await toSubmit()], [day(-1), day(29), "Ms. Rahman", 0]);
  await rejects("submitting twice", () => submit(), /already submitted/);
  await rejects("changing a bill the customer has", () => prepare(today), /already has this bill/);
  await rejects("cancelling nothing: a bill that is not there", () => bills.withdrawBill("00000000-0000-4000-8000-000000000000", "x", actor), /not found/i);
  await bills.withdrawBill(invoice.id, "Wrong address", actor);
  assert.equal(await toSubmit(), 1);
  assert.equal((await submit()).billNo, bill.billNo);
  assert.equal(await prisma.journalEntry.count(), entries);
  ok(`bill ${bill.billNo}: made, submitted, taken back, submitted again under one number; the books have the invoice only once`);

  // ── Money, PO numbers in every list, and the report of the order
  await fin.createReceipt(fin.receiptSchema.parse({ customerId: customer.id, date: today, amount: 30000, method: "BANK", accountId: bank.id, allocations: [{ invoiceId: invoice.id, amount: 30000 }] }), actor);
  await pur.createSupplierPayment(pur.supplierPaymentSchema.parse({ supplierId: abroad.id, poId: po.id, date: today, amount: 20000, method: "BANK", accountId: bank.id }), actor);
  const poNo = (await pur.getPurchaseOrder(po.id)).no;
  const quotation = (await qt.listQuotations()).find((q) => q.id === revised.id)!;
  const listed = JSON.stringify([quotation, (await fin.listInvoices())[0], (await ord.listDeliveries())[0], (await pur.listGoodsReceipts()).find((g) => g.po.id === po.id)].map((r) => JSON.stringify(r).includes("PO-IMP-1")));
  assert.equal(listed, "[true,true,true,true]");
  const moves = await money.allTransactions({ from: new Date(day(-30)), to: new Date(day(1)), business: "CORPORATE_GIFTS" });
  const mine = moves.filter((m) => m.pos.includes("PO-IMP-1")).map((m) => m.kind).sort();
  assert.deepEqual(mine, ["CUSTOMER_RECEIPT", "GIFT_DELIVERY", "GIFT_EXPENSE", "GIFT_EXPENSE", "GIFT_INVOICE", "GOODS_RECEIPT", "SUPPLIER_PAYMENT"]);
  assert.deepEqual(moves.filter((m) => m.pos.includes(poNo) && m.kind === "GOODS_RECEIPT").length, 1);
  assert.deepEqual(poNumbers({ customerPoNo: "A", purchaseOrders: [{ no: "B" }] }), ["A", "B"]);
  ok("lists and transactions are found by the customer's PO and by ours");

  let report = await orderReport(orderId, actor);
  assert.deepEqual([report.money.in, report.money.out, report.money.net, report.cash.at(-1)!.balance], [30000, 23500, 6500, 6500]); // 20,000 + 3,200 + 300
  assert.deepEqual([report.money.toReceive, report.money.toPaySuppliers, report.order.closedAt], [9600, 4000, null]);
  const ofOrder = new Set(moves.filter((m) => m.pos.includes("PO-IMP-1")).map((m) => m.id));
  assert.equal(moves.filter((m) => ofOrder.has(m.id)).reduce((t, m) => t + m.money, 0), report.money.net);
  const stages = report.events.map((e) => e.stage);
  assert.deepEqual([stages[0], new Set(stages).size, report.events.every((e, i, list) => !i || list[i - 1].date <= e.date)], ["Inquiry", 8, true]);
  assert.equal(report.profit!.grossProfit, 36000 - 24000 - 3200 - 200);
  ok("order report: every step in order of time; its cash is the same as in the books; profit counts the import costs");
  await fin.createReceipt(fin.receiptSchema.parse({ customerId: customer.id, date: today, amount: 9600, method: "BANK", accountId: bank.id, allocations: [{ invoiceId: invoice.id, amount: 9600 }] }), actor);
  await pur.createSupplierPayment(pur.supplierPaymentSchema.parse({ supplierId: abroad.id, poId: po.id, date: today, amount: 4000, method: "BANK", accountId: bank.id }), actor);
  report = await orderReport(orderId, { ...actor, role: "SALES_OFFICER" });
  assert.deepEqual([report.money.net, report.money.toReceive, report.money.toPaySuppliers, report.profit], [12100, 0, 0, null]);
  ok("after the last payments 12,100 is in hand and nothing is open; the profit is only for those who may see it");

  // ── Transport of imported goods in the cost sheet of the item: 297 + 13 = 310
  const withTransport = await inq.createInquiry(inq.inquirySchema.parse({ customerId: customer.id, date: today, items: [{ description: "Imported lamp", qty: 100, purchaseCost: 297, transportCost: 8 }] }), actor);
  const lamp = (await inq.getInquiry(withTransport.id)).items[0];
  await inq.updateInquiry(withTransport.id, inq.inquirySchema.parse({ customerId: customer.id, date: today, items: [{ id: lamp.id, description: "Imported lamp", qty: 100, purchaseCost: 297, transportCost: 13 }] }), actor);
  const lampQuote = (await qt.getQuotation((await qt.createQuotationFromInquiry(withTransport.id, { pricingMethod: "MARKUP", pct: 20 }, actor)).id)).items[0];
  assert.deepEqual([Number(lampQuote.unitCost), Number(lampQuote.unitPrice), (await inq.listInquiries()).find((i) => i.id === withTransport.id)!.estCost], [310, 372, 31000]);
  ok("the transport cost of an item is in its unit cost and in the quoted price");

  // ── Purchase order with VAT, discount and transport: 10 × 100 + 10% − 50 + 30 = 1,080
  const poster = await masters.createProduct(masters.productSchema.parse({ name: "Poster", unit: "pcs" }));
  const buy = (more: object) => pur.createPurchaseOrder(pur.poSchema.parse({ supplierId: local.id, date: today, expectedDate: day(14), items: [{ productId: poster.id, description: "Poster 400 mm", qty: 10, unitCost: 100 }], ...more }), actor);
  const paper = await buy({ vatPct: 10, prNo: "34001015", prDate: day(-5), paymentTerms: "Pay within 30 days" });
  const details = async (id: string, more: object) => { const p = await pur.getPurchaseOrder(id); return pur.updatePoDetails(id, pur.poDetailsSchema.parse({ prNo: p.prNo, paymentTerms: p.paymentTerms, vatPct: p.vatPct.toString(), discount: p.discount.toString(), transportCharge: p.transportCharge.toString(), ...more }), actor); };
  assert.equal((await pur.getPurchaseOrder(paper.id)).total, 1100);
  await details(paper.id, { discount: 50, transportCharge: 30, items: [{ id: (await pur.getPurchaseOrder(paper.id)).items[0].id, spec: "Glossy", packSize: "5" }] });
  const printed = await pur.getPurchaseOrder(paper.id);
  assert.deepEqual([printed.total, printed.prNo, printed.items[0].spec, printed.items[0].landedCost, printed.status], [1080, "34001015", "Glossy", 108, "ORDERED"]);
  await rejects("a discount above the value of the purchase order", () => details(paper.id, { discount: 5000 }), /more than the purchase order/);
  const payable = async () => { const { _sum } = await prisma.journalLine.aggregate({ where: { account: { code: ACC.PAYABLE }, partyId: local.id }, _sum: { debit: true, credit: true } }); return Number(_sum.credit) - Number(_sum.debit); };
  const owed = await payable();
  await rejects("paying more than the total of the paper", () => pur.createSupplierPayment(pur.supplierPaymentSchema.parse({ supplierId: local.id, poId: paper.id, date: today, amount: 1081, method: "BANK", accountId: bank.id }), actor), /extra payment/);
  await pur.receiveGoods(paper.id, pur.receiveSchema.parse({ date: today, warehouseId: wh.id, items: [{ poItemId: printed.items[0].id, qty: 10 }] }), actor);
  assert.deepEqual([await stockOf(poster.id), (await payable()) - owed, (await pur.listPurchaseOrders()).find((p) => p.id === paper.id)!.due], [[10, 1080], 1080, 1080]);
  ok("VAT, discount and transport of a purchase order are in its total, in the stock value and in what the supplier gets");
  await rejects("other amounts after the goods came", () => details(paper.id, { vatPct: 15 }), /already received/);
  await details(paper.id, { paymentTerms: "Cash" });
  const stage = (role: string, limit: number | null) => ({ name: "", role, userId: null, limit });
  await saveSettings({ company: await getCompany(), gifts: giftsSettingsSchema.parse({ ...(await getGiftsSettings()), poApproval: [stage("GENERAL_MANAGER", 1050)] }) });
  const small = await buy({});
  assert.equal(small.status, "ORDERED");
  await details(small.id, { vatPct: 10 });
  const waiting = await pur.getPurchaseOrder(small.id);
  assert.deepEqual([waiting.status, waiting.approval?.status, waiting.approval?.steps.length], ["PENDING_APPROVAL", "PENDING", 2]);
  await details(small.id, { cc: "Accounts" });
  assert.equal((await pur.getPurchaseOrder(small.id)).status, "PENDING_APPROVAL");
  await details(small.id, { vatPct: 0 });
  assert.equal((await pur.getPurchaseOrder(small.id)).status, "ORDERED");
  ok("a changed total goes through the approval again; other details do not");

  // ── More than ordered: 1,000 wanted, 1,020 come, 1,020 go to the customer
  await saveSettings({ company: await getCompany(), gifts: giftsSettingsSchema.parse({ ...(await getGiftsSettings()), poApproval: [], autoInvoice: true }) });
  const more = async (extraFree: boolean) => {
    const i = await inq.createInquiry(inq.inquirySchema.parse({ customerId: customer.id, date: today, items: [{ description: extraFree ? "Mug" : "Pen", qty: 1000, purchaseCost: 10 }] }), actor);
    const q = await qt.createQuotationFromInquiry(i.id, { pricingMethod: "MARKUP", pct: 100 }, actor);
    await qt.submitQuotation(q.id, actor);
    await qt.sendQuotation(q.id, actor);
    const o = await qt.acceptQuotation(q.id, qt.acceptSchema.parse({}), actor);
    await ord.releaseOrder(o.id, { note: null }, actor);
    const l = (await ord.getOrder(o.id)).items[0];
    const p = await ord.createOrderPurchase(o.id, ord.orderPoSchema.parse({ supplierId: local.id, date: today, items: [{ orderItemId: l.id, qty: 1000, unitCost: 10 }] }), actor);
    const was = await payable();
    await pur.receiveGoods(p.id, pur.receiveSchema.parse({ date: today, warehouseId: wh.id, items: [{ poItemId: (await pur.getPurchaseOrder(p.id)).items[0].id, qty: 1020, extraFree }] }), actor);
    const got = await pur.getPurchaseOrder(p.id);
    assert.deepEqual([got.status, got.items[0].receivedQty, got.items[0].extraQty, got.items[0].outstandingQty], ["RECEIVED", 1020, 20, 0]);
    return { orderId: o.id, line: l, stock: await stockOf(l.productId), owed: (await payable()) - was, left: (await ord.getOrder(o.id)).items[0].reservedQty };
  };
  const [paidExtra, freeExtra] = [await more(false), await more(true)];
  assert.deepEqual([paidExtra.stock, paidExtra.owed, paidExtra.left, freeExtra.stock, freeExtra.owed], [[1020, 10200], 10200, 1020, [1020, 10000], 10000]);
  ok("1,020 received for 1,000: the extra is in stock and owed to the supplier, or costs nothing when it was given free");
  const give = (qty: number, freeQty: number) => ord.createDelivery(paidExtra.orderId, ord.deliverySchema.parse({ date: today, warehouseId: wh.id, items: [{ orderItemId: paidExtra.line.id, qty, freeQty }] }), actor);
  await rejects("more than ordered without calling it free", () => give(1020, 0), /free extra/);
  await rejects("more free pieces than there are", () => give(1000, 21), /Not enough stock/);
  const gift = await give(1000, 20);
  const given = await ord.getOrder(paidExtra.orderId);
  const [g] = given.items;
  assert.deepEqual([given.status, g.deliveredQty, g.freeQty, g.freeCost, g.invoicedQty, g.reservedQty, await stockOf(g.productId)], ["DELIVERED", 1000, 20, 200, 1000, 0, [0, 0]]);
  assert.deepEqual([Number((await fin.getInvoice(gift.invoice!.id)).total), given.profit.order.goodsCost, given.profit.order.grossProfit], [20000, 10200, 9800]);
  assert.equal(given.closeChecks.some((c) => /not invoiced|reserved|not delivered/.test(c)), false);
  assert.equal((await listReminders({ days: 7 })).bills.some((b) => b.recordId === paidExtra.orderId), false);
  ok("1,000 and 20 free to the customer: 1,000 are billed, 1,020 leave the stock, and the free ones lower the profit by 200");
  assert.equal(await booksBalance(), true);
  ok("the books balance");

  console.log(`\nAll ${step} checks passed.`);
  await prisma.$disconnect();
}

main().catch((error) => {
  console.error("\nFAILED:", error);
  process.exit(1);
});
