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
import { dashboard } from "@/features/dashboard/server";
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
import { forOrderViewer } from "@/lib/redact";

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
  const owner = await prisma.user.findFirstOrThrow({ where: { role: "OWNER" } });
  const actor: Actor = { id: owner.id, name: owner.name, role: "OWNER" };
  const sales: Actor = { id: owner.id, name: "Sales", role: "SALES" };
  const wh = await prisma.warehouse.findFirstOrThrow({ where: { code: "MAIN" } });
  ok("seeded chart of accounts, warehouse, settings, owner");

  const customer = await masters.createCustomer(masters.customerSchema.parse({ name: "Acme Pharma Ltd", creditDays: 30, contacts: [{ name: "Ms. Rahman", isPrimary: true }] }));
  const supA = await masters.createSupplier(masters.supplierSchema.parse({ name: "Dhaka Gifts" }));
  const supB = await masters.createSupplier(masters.supplierSchema.parse({ name: "Shenzhen Promo", country: "China" }));
  ok(`masters: ${customer.code}, ${supA.code}, ${supB.code}`);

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
  await qt.sendQuotation(quote.id);
  assert.equal((await prisma.giftInquiry.findUniqueOrThrow({ where: { id: inquiry.id } })).status, "QUOTED");
  const rev2 = await qt.reviseQuotation(quote.id, actor);
  assert.equal((await qt.getQuotation(quote.id)).status, "SUPERSEDED");
  await rejects("superseded revision cannot be accepted", () => qt.acceptQuotation(quote.id, qt.acceptSchema.parse({}), actor), /./);
  await qt.updateQuotation(rev2.id, qt.quotationUpdateSchema.parse({ date: today, pricingMethod: "MARGIN", vatPct: 0, items: [{ id: (await qt.getQuotation(rev2.id)).items[0].id, unitPrice: 400, description: "Branded steel water bottle" }] }));
  await qt.submitQuotation(rev2.id, actor);
  await qt.sendQuotation(rev2.id);
  const order0 = await qt.acceptQuotation(rev2.id, qt.acceptSchema.parse({ customerPoNo: "PO-ACME-77" }), actor);
  assert.equal((await prisma.giftInquiry.findUniqueOrThrow({ where: { id: inquiry.id } })).status, "WON");
  ok(`revision 2 approved, sent, accepted → order ${order0.no}; inquiry WON`);

  // ── Purchase and receipt
  let order = await ord.getOrder(order0.id);
  const line = order.items[0];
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
  await rejects("credit beyond the open amount", () => fin.createCreditNote(fin.creditNoteSchema.parse({ invoiceId: inv.id, date: today, reason: "too much", items: [{ orderItemId: line.id, qty: 10 }] }), actor), /open|exceed|more/i);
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
  await qt.sendQuotation(draft2.id);
  const order2 = await qt.acceptQuotation(draft2.id, qt.acceptSchema.parse({}), actor);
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

  // ── Each business sees only its own records
  const all = { from: new Date("2000-01-01"), to: new Date(today) };
  const board = () => dashboard(all, "OWNER");
  const seen = async (business: Business) =>
    JSON.stringify(await Promise.all([pur.listPurchaseOrders(business), pur.listGoodsReceipts(business), pur.listSupplierPayments(business), fin.listReceipts(business), fin.listJournals({ ...all, business }), fin.listAccounts(business), fin.trialBalance({ ...all, business }), fin.balanceSheet(all.to, business), fin.cashFlow({ ...all, business }), fin.receivableAging(all.to, business), fin.payableAging(all.to, business)]));
  const [giftsBefore, boardBefore] = [await seen("CORPORATE_GIFTS"), JSON.stringify(await board())];
  assert.ok((await pur.listPurchaseOrders("CORPORATE_GIFTS")).length > 0);
  assert.equal((await pur.listPurchaseOrders("INDENTING")).length + (await pur.listGoodsReceipts("INDENTING")).length + (await fin.listReceipts("INDENTING")).length + (await fin.listJournals({ ...all, business: "INDENTING" })).length, 0);
  const cash = await prisma.account.findFirstOrThrow({ where: { code: ACC.CASH } });
  const capital = await prisma.account.findFirstOrThrow({ where: { type: "EQUITY", isGroup: false } });
  await fin.createManualJournal(fin.manualJournalSchema.parse({ date: today, business: "INDENTING", memo: "Opening cash", lines: [{ account: cash.code, debit: 777 }, { account: capital.code, credit: 777 }] }), actor);
  assert.equal(await seen("CORPORATE_GIFTS"), giftsBefore);
  assert.equal(JSON.stringify(await board()), boardBefore);
  assert.equal((await fin.balanceSheet(all.to, "INDENTING")).totalAssets, 777);
  assert.equal((await fin.accountLedger(cash.id, { ...all, business: "INDENTING" })).closing, 777);
  assert.equal((await fin.balanceSheet(all.to)).totalAssets, Math.round((bs.totalAssets + 777) * 100) / 100);
  assert.equal(businessFromCookies("a=1; pl_business=INDENTING"), "INDENTING");
  assert.equal(businessFromCookies("pl_business=nonsense"), "CORPORATE_GIFTS");
  ok("businesses are kept apart: another business's entry changes nothing in Corporate Gifts, and the group total has both");

  console.log(`\nAll ${step} checks passed.`);
  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error("\nFAILED:", error);
  process.exit(1);
});
