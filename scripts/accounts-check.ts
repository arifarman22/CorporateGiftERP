/**
 * Checks the accounts against an EMPTY, throwaway database (never Neon): tax kept back by customers,
 * refunds, cancelled costs, the balance limit, results per company, closing, bank statements, fixed
 * assets and salaries. After every part the books must balance.
 *
 *   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55433/postgres?sslmode=disable npm run check:accounts
 */
import "dotenv/config";
import assert from "node:assert/strict";
import { seed } from "../prisma/seed";
import { giftsSettingsSchema, getCompany, getGiftsSettings, saveSettings } from "@/features/admin/settings";
import * as assets from "@/features/finance/assets";
import * as closing from "@/features/finance/closing";
import * as money from "@/features/finance/money";
import * as office from "@/features/finance/office";
import { orderResults } from "@/features/finance/order-results";
import * as changes from "@/features/finance/payment-changes";
import * as pay from "@/features/finance/payroll";
import * as rec from "@/features/finance/reconciliation";
import * as fin from "@/features/finance/server";
import * as ord from "@/features/gifts/server/orders";
import * as stk from "@/features/inventory/server";
import * as companies from "@/features/masters/companies";
import * as masters from "@/features/masters/server";
import * as pur from "@/features/purchase/server";
import { ACC } from "@/lib/accounting";
import type { Actor } from "@/lib/auth/actor";
import { addMonths, monthEnd, monthStart } from "@/lib/months";
import { db } from "@/lib/prisma/client";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const now = new Date(iso(new Date()));
const today = iso(now);
/** n months ago, on the first day. */
const month = (n: number) => addMonths(monthStart(now), -n);
let step = 0;
const ok = (label: string) => console.log(`  ✓ ${++step}. ${label}`);
async function rejects(label: string, fn: () => Promise<unknown>, pattern: RegExp) {
  await assert.rejects(fn, (e: Error) => pattern.test(e.message) || (console.error(e.message), false), label);
  ok(`refused: ${label}`);
}

async function main() {
  if (/neon\.tech/.test(process.env.DATABASE_URL ?? "")) throw new Error("accounts-check writes test data; point DATABASE_URL at a throwaway database, not Neon.");
  const prisma = db();
  if ((await prisma.journalEntry.count()) > 0) throw new Error("Database is not empty; use a fresh one.");
  await seed(prisma, { phone: "01700000000", password: "Check@12345" });
  const user = await prisma.user.findFirstOrThrow({ where: { role: "OWNER" } });
  const actor: Actor = { id: user.id, name: user.name, role: "OWNER" };
  await saveSettings({ company: await getCompany(), gifts: giftsSettingsSchema.parse({ ...(await getGiftsSettings()), quotationApproval: [], poApproval: [], paymentApproval: [], autoPurchase: false, autoInvoice: false }) });
  const main = await prisma.company.findFirstOrThrow({ where: { isDefault: true } });
  const second = await companies.createCompany(companies.companyRecordSchema.parse({ name: "Second Company" }));
  const wh = await prisma.warehouse.findFirstOrThrow();
  const supplier = await masters.createSupplier(masters.supplierSchema.parse({ name: "Supplier" }));
  const customer = await masters.createCustomer(masters.customerSchema.parse({ name: "Customer", creditDays: 30 }));
  const ever = { from: new Date("2000-01-01"), to: now, business: "CORPORATE_GIFTS" as const };

  /** Balance of an account: debit − credit. */
  const bal = async (code: string, companyId?: string | null) => {
    const { _sum } = await prisma.journalLine.aggregate({ where: { account: { code }, entry: { companyId } }, _sum: { debit: true, credit: true } });
    return Math.round((Number(_sum.debit ?? 0) - Number(_sum.credit ?? 0)) * 100) / 100;
  };
  const same = (a: number, b: number, label: string) => assert.ok(Math.abs(a - b) < 0.005, `${label}: ${a} ≠ ${b}`);
  /** Whatever happened: debit = credit, every company's sheet balances, and the sub-ledgers agree with the documents. */
  async function booksAgree() {
    let assetsTotal = 0;
    for (const companyId of [undefined, main.id, second.id, null]) {
      const s = await fin.balanceSheet(now, undefined, companyId);
      same(s.totalAssets, s.totalLiabilities + s.totalEquity, `balance sheet of ${companyId}`);
      if (companyId !== undefined) assetsTotal += s.totalAssets;
      const profit = s.equity.find((l) => l.id === "result")?.amount ?? 0;
      same((await orderResults(now, undefined, companyId)).total, profit, `order results of ${companyId}`);
      const pl = await fin.profitAndLoss({ ...ever, companyId });
      same(pl.totals.TOTAL.net, profit, `profit and loss of ${companyId}`);
    }
    same(assetsTotal, (await fin.balanceSheet(now)).totalAssets, "companies together");
    const invoices = await fin.listInvoices();
    same(await bal(ACC.RECEIVABLE), invoices.reduce((t, i) => t + i.outstanding, 0), "receivable = open invoices");
    same(-(await bal(ACC.CUSTOMER_ADVANCES)), (await fin.listReceipts()).reduce((t, r) => t + r.unapplied, 0), "advances = unused receipts");
  }

  const bank = await money.createMoneyAccount(money.moneyAccountSchema.parse({ name: "City Bank", opening: 100000, date: iso(month(6)) }), actor);
  const cashIn = async () => bal(bank.code);
  await booksAgree();

  // ── Balance limit
  const rent = (amount: number, more = {}) => office.createOfficeExpense(office.officeExpenseSchema.parse({ date: today, category: "Office rent", amount, method: "BANK", accountId: bank.id, ...more }), actor);
  await rejects("paying more than the account holds", () => rent(100000.01), /holds only 1,00,000\.00/);
  assert.equal(await prisma.officeExpense.count(), 0);
  const edit = (allowOverdraft: boolean) => money.updateMoneyAccount(bank.id, money.moneyAccountUpdateSchema.parse({ name: "City Bank", isActive: true, allowOverdraft }));
  await edit(true);
  const over = await rent(120000);
  assert.equal(await cashIn(), -20000);
  await edit(false);
  await office.cancelOfficeExpense(over.id, "Test", actor);
  const race = await Promise.allSettled([rent(70000), rent(70000)]);
  assert.deepEqual(race.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
  await office.cancelOfficeExpense((await prisma.officeExpense.findFirstOrThrow({ where: { cancelledAt: null } })).id, "Test", actor);
  assert.equal(await cashIn(), 100000);
  await booksAgree();
  ok("an overdraft account may go below zero; two payments at once cannot use the same money");

  // ── An order of each company
  async function sell(companyId: string, qty: number, price: number, cost: number, vatPct = 0) {
    const { id } = await ord.createDirectOrder(ord.directOrderSchema.parse({ customerId: customer.id, companyId, ownerId: user.id, date: today, vatPct, items: [{ description: `Gift ${price}-${companyId.slice(0, 4)}`, qty, unitPrice: price, unitCost: cost }] }), actor);
    if (!(await prisma.giftOrder.findUniqueOrThrow({ where: { id } })).releasedAt) await ord.releaseOrder(id, { note: null }, actor);
    const line = (await ord.getOrder(id)).items[0];
    const po = await ord.createOrderPurchase(id, ord.orderPoSchema.parse({ supplierId: supplier.id, date: today, items: [{ orderItemId: line.id, qty, unitCost: cost }] }), actor);
    if ((await pur.getPurchaseOrder(po.id)).status === "PENDING_APPROVAL") await pur.decidePurchaseOrder(po.id, pur.poDecisionSchema.parse({ approve: true }), actor);
    const poItem = await prisma.purchaseOrderItem.findFirstOrThrow({ where: { poId: po.id } });
    await pur.receiveGoods(po.id, pur.receiveSchema.parse({ date: today, warehouseId: wh.id, items: [{ poItemId: poItem.id, qty }] }), actor);
    await ord.createDelivery(id, ord.deliverySchema.parse({ date: today, warehouseId: wh.id, items: [{ orderItemId: line.id, qty }] }), actor);
    const invoice = await ord.createInvoice(id, ord.invoiceSchema.parse({ date: today, items: [{ orderItemId: line.id, qty }] }), actor);
    return { id, line, po, invoice };
  }
  const a = await sell(main.id, 100, 1000, 600, 10); // 1,00,000 + 10,000 VAT
  const b = await sell(second.id, 50, 1000, 700); // 50,000
  await booksAgree();
  ok("sales of two companies: each company's balance sheet balances and together they are the whole");

  // ── VAT and AIT kept back
  const receive = (body: object) => fin.createReceipt(fin.receiptSchema.parse({ customerId: customer.id, date: today, method: "BANK", accountId: bank.id, ...body }), actor);
  await rejects("more tax kept back than the whole amount", () => receive({ amount: 100, vatKept: 60, aitKept: 50 }), /more than the whole/);
  const before = await cashIn();
  const got = await receive({ amount: 110000, vatKept: 10000, aitKept: 5000, allocations: [{ invoiceId: a.invoice.id, amount: 110000 }] });
  assert.deepEqual([(await cashIn()) - before, await bal(ACC.VAT_KEPT), await bal(ACC.AIT_KEPT), (await fin.getInvoice(a.invoice.id)).status], [95000, 10000, 5000, "PAID"]);
  await fin.saveCertificates(got.id, fin.certificateSchema.parse({ vatCertNo: "M-6.6/12", aitCertNo: "" }));
  const [kept] = await fin.listTaxKept();
  assert.deepEqual([kept.vatCertNo, kept.aitCertNo, kept.invoices.length], ["M-6.6/12", null, 1]);
  await booksAgree();
  ok("an invoice paid with VAT and AIT kept back is fully paid; only the money that came is in the bank");
  const late = await receive({ amount: 2000, aitKept: 2000, allocations: [{ invoiceId: b.invoice.id, amount: 2000 }] });
  assert.equal((await fin.getReceipt(late.id)).money, 0);
  assert.equal((await fin.getInvoice(b.invoice.id)).outstanding, 48000);
  ok("a certificate alone, without money, settles its part of an invoice");
  const change = (id: string, body: object) => changes.requestPaymentChange("CUSTOMER_RECEIPT", id, changes.paymentChangeSchema.parse({ date: today, method: "BANK", accountId: bank.id, reason: "Typing error", ...body }), actor);
  await change(got.id, { amount: 110000, vatKept: 10000, aitKept: 3000 });
  assert.deepEqual([(await cashIn()) - before, await bal(ACC.AIT_KEPT), (await fin.getInvoice(a.invoice.id)).status], [97000, 5000, "PAID"]);
  await change(got.id, { amount: 110000, vatKept: 10000, aitKept: 5000 });
  await booksAgree();
  ok("the tax kept back can be corrected like any other value of a receipt");

  // ── Credit note on a paid invoice, refund
  const refund = (receiptId: string, amount: number) => fin.createRefund(fin.refundSchema.parse({ receiptId, date: today, amount, method: "BANK", accountId: bank.id, reason: "Goods returned" }), actor);
  await rejects("refunding money that is on an invoice", () => refund(got.id, 1), /Only 0\.00/);
  await fin.createCreditNote(fin.creditNoteSchema.parse({ invoiceId: a.invoice.id, date: today, reason: "10 returned", warehouseId: wh.id, items: [{ orderItemId: a.line.id, qty: 10, returnQty: 10 }] }), actor);
  let inv = await fin.getInvoice(a.invoice.id);
  assert.deepEqual([inv.status, inv.outstanding, inv.credited, inv.paid, (await fin.getReceipt(got.id)).unapplied], ["PAID", 0, 11000, 99000, 11000]);
  await booksAgree();
  ok("a credit note on a paid invoice turns what was paid for it into an advance");
  const given = await refund(got.id, 4000);
  await rejects("refunding more than is left", () => refund(got.id, 7000.02), /Only 7000\.00/);
  await rejects("using a refunded advance", () => fin.applyAdvance({ receiptId: got.id, invoiceId: a.invoice.id, amount: 8000, date: now }, actor), /Only 7000\.00/);
  await booksAgree();
  await fin.cancelRefund(given.id, "Cheque not cashed", actor);
  await rejects("cancelling a refund twice", () => fin.cancelRefund(given.id, "x", actor), /already cancelled/);
  assert.equal((await fin.getReceipt(got.id)).unapplied, 11000);
  await refund(got.id, 11000);
  assert.deepEqual([(await fin.getReceipt(got.id)).unapplied, await bal(ACC.CUSTOMER_ADVANCES)], [0, 0]);
  await booksAgree();
  ok("a refund leaves the bank and the advance; a cancelled one comes back");
  await rejects("lowering a receipt below what was refunded", () => change(got.id, { amount: 10000, vatKept: 0, aitKept: 0 }), /already refunded/);
  await change(got.id, { amount: 100000, vatKept: 10000, aitKept: 5000 });
  inv = await fin.getInvoice(a.invoice.id);
  assert.deepEqual([inv.outstanding, inv.status], [10000, "PARTIALLY_PAID"]);
  await booksAgree();
  await change(got.id, { amount: 110000, vatKept: 10000, aitKept: 5000 });
  await fin.applyAdvance({ receiptId: got.id, invoiceId: a.invoice.id, amount: 10000, date: now }, actor);
  assert.equal((await fin.getInvoice(a.invoice.id)).status, "PAID");
  await booksAgree();
  ok("a receipt with a credit note and a refund can still be corrected, down and up again");

  // ── Cancelled order cost
  const cost = await ord.addOrderExpense(a.id, ord.expenseSchema.parse({ date: today, type: "TRANSPORT", amount: 3000, paidFrom: "BANK", accountId: bank.id }), actor);
  const profitWith = (await ord.getOrder(a.id)).profit.order;
  const cashWith = await cashIn();
  await ord.cancelOrderExpense(cost.id, "Belongs to another order", actor);
  const profitWithout = (await ord.getOrder(a.id)).profit.order;
  assert.deepEqual([profitWith.directCost, profitWithout.directCost, (await cashIn()) - cashWith], [3000, 0, 3000]);
  await rejects("cancelling a cost twice", () => ord.cancelOrderExpense(cost.id, "x", actor), /already cancelled/);
  await booksAgree();
  ok("a cancelled order cost gives the money back and leaves the profit of the order");

  // ── Cartons and packaging go through the stock
  const carton = await masters.createProduct(masters.productSchema.parse({ name: "Carton 5 ply", category: "Packaging" }));
  const pack = async (more: object) => ord.addOrderExpense(a.id, ord.expenseSchema.parse({ date: today, type: "CARTON", productId: carton.id, warehouseId: wh.id, paidFrom: "BANK", accountId: bank.id, ...more }), actor);
  const held = async () => {
    const row = (await stk.stockSummary()).find((r) => r.product.id === carton.id);
    return [row?.qty ?? 0, row?.value ?? 0];
  };
  const direct = async () => (await ord.getOrder(a.id)).profit.order.directCost;
  const [inventory0, cashBefore] = [await bal(ACC.INVENTORY), await cashIn()];
  await rejects("a carton cost without the item", () => pack({ amount: 100, boughtQty: 10, usedQty: 5, productId: null }), /Choose the carton/);
  await rejects("using more cartons than there are", () => pack({ paidFrom: "STOCK", usedQty: 1 }), /Not enough stock/);
  await rejects("transport from stock", () => pack({ type: "TRANSPORT", paidFrom: "STOCK" }), /Only cartons/);
  const bought = await pack({ amount: 1000, boughtQty: 100, usedQty: 60 });
  assert.deepEqual([await held(), await direct(), (await bal(ACC.INVENTORY)) - inventory0, (await cashIn()) - cashBefore], [[40, 400], 600, 400, -1000]);
  await booksAgree();
  const taken = await pack({ paidFrom: "STOCK", usedQty: 30 });
  assert.deepEqual([await held(), await direct(), (await cashIn()) - cashBefore], [[10, 100], 900, -1000]);
  await booksAgree();
  ok("bought cartons go into stock; only the used part is a cost of the order, the rest can be used later");
  await rejects("cancelling a purchase whose cartons are used elsewhere", () => ord.cancelOrderExpense(bought.id, "x", actor), /already used elsewhere/);
  assert.deepEqual(await held(), [10, 100]);
  await ord.cancelOrderExpense(taken.id, "Wrong order", actor);
  assert.deepEqual([await held(), await direct()], [[40, 400], 600]);
  await ord.cancelOrderExpense(bought.id, "Wrong order", actor);
  assert.deepEqual([await held(), await direct(), await bal(ACC.INVENTORY), await cashIn()], [[0, 0], 0, inventory0, cashBefore]);
  const uneven = await pack({ type: "PACKAGING", amount: 1000, boughtQty: 3000, usedQty: 3000 });
  assert.deepEqual([await held(), await direct(), await bal(ACC.INVENTORY)], [[0, 0], 1000, inventory0]);
  await ord.cancelOrderExpense(uneven.id, "Test", actor);
  await booksAgree();
  ok("a cancelled carton cost puts stock, money and ledger back; an uneven unit price loses nothing");

  // ── Office cost per company
  const share = async (id: string) => (await ord.getOrder(id)).profit.order.overhead;
  const net = [90000, 50000];
  await rent(14000);
  assert.deepEqual([await share(a.id), await share(b.id)], net.map((v) => (14000 * v) / 140000));
  await rent(5000, { companyId: second.id });
  assert.deepEqual([await share(a.id), await share(b.id)], [9000, 10000]);
  const secondSheet = await orderResults(now, "CORPORATE_GIFTS", second.id);
  assert.deepEqual([secondSheet.rows.map((r) => [r.id, r.net]), secondSheet.total], [[[b.id, 5000]], 10000]);
  await booksAgree();
  ok("the office cost of one company is carried by its own orders, a common one by all");
  const loose = await pur.createSupplierPayment(pur.supplierPaymentSchema.parse({ supplierId: supplier.id, companyId: second.id, date: today, amount: 1000, method: "BANK", accountId: bank.id }), actor);
  const onPo = await pur.createSupplierPayment(pur.supplierPaymentSchema.parse({ supplierId: supplier.id, poId: a.po.id, companyId: second.id, date: today, amount: 1000, method: "BANK", accountId: bank.id }), actor);
  assert.deepEqual([loose.companyId, onPo.companyId], [second.id, main.id]);
  await booksAgree();
  ok("a supplier payment belongs to the company of its PO, else to the chosen one");

  // ── Fixed assets
  const laptop = await assets.createAsset(assets.assetSchema.parse({ name: "Laptop", category: "Computer", date: iso(month(3)), cost: 10000, salvage: 0, lifeMonths: 3, accountId: bank.id }), actor);
  await rejects("depreciation of a month that is not over", () => assets.runDepreciation({ month: addMonths(now, 1) }, actor), /not over/);
  assert.equal((await assets.runDepreciation({ month: month(2) }, actor)).total, 6666.67);
  assert.equal((await assets.runDepreciation({ month: month(2) }, actor)).total, 0);
  assert.equal((await assets.runDepreciation({ month: month(1) }, actor)).total, 3333.33);
  assert.deepEqual([await bal(ACC.DEPRECIATED), await bal(ACC.DEPRECIATION)], [-10000, 10000]);
  await booksAgree();
  ok("depreciation: equal months, never twice, and the last month takes the rounding");
  const desk = await assets.createAsset(assets.assetSchema.parse({ name: "Desk", category: "Furniture", companyId: second.id, date: iso(month(2)), cost: 12000, lifeMonths: 12, owned: true, openingDepreciation: 6000 }), actor);
  await assets.disposeAsset(desk.id, assets.disposalSchema.parse({ date: today, soldFor: 5000, accountId: bank.id }), actor);
  // 6,000 left, two months of 1,000 → worth 4,000, sold for 5,000.
  assert.deepEqual([await bal(ACC.ASSET_SALE), await bal(ACC.FIXED_ASSETS), await bal(ACC.ASSET_SALE, second.id)], [-1000, 10000, -1000]);
  await rejects("selling an asset twice", () => assets.disposeAsset(desk.id, assets.disposalSchema.parse({ date: today }), actor), /already sold/);
  await assets.cancelAsset(laptop.id, "Private purchase", actor);
  assert.deepEqual([await bal(ACC.FIXED_ASSETS), await bal(ACC.DEPRECIATED)], [0, 0]);
  await booksAgree();
  ok("an asset owned before, its sale with a gain, and an asset entered by mistake");

  // ── Salaries
  const person = (name: string, salary: number, companyId: string | null = null) => pay.createEmployee(pay.employeeSchema.parse({ name, salary, companyId }));
  const [rahim, karim] = [await person("Rahim", 20000), await person("Karim", 30000, second.id)];
  const adv = await pay.giveAdvance(pay.salaryAdvanceSchema.parse({ employeeId: rahim.id, amount: 5000, date: today, method: "BANK", accountId: bank.id }), actor);
  const sheetOf = (items: object[], m = month(1)) => pay.createSalarySheet(pay.salarySheetSchema.parse({ month: iso(m).slice(0, 7), items }), actor);
  await rejects("taking back more advance than was given", () => sheetOf([{ employeeId: rahim.id, salary: 20000, advance: 5001 }]), /only 5,000\.00/);
  await rejects("taking off more than is earned", () => sheetOf([{ employeeId: rahim.id, salary: 2000, advance: 5000 }]), /More is taken off/);
  const officeBefore = await bal(ACC.OFFICE);
  const run = await sheetOf([{ employeeId: rahim.id, salary: 20000, bonus: 1000, deduction: 500, tax: 200, advance: 3000 }, { employeeId: karim.id, salary: 30000 }]);
  assert.deepEqual([(await bal(ACC.OFFICE)) - officeBefore, await bal(ACC.SALARY_PAYABLE), await bal(ACC.SALARY_TAX), await bal(ACC.SALARY_ADVANCES), await bal(ACC.SALARY_PAYABLE, second.id)], [50500, -47300, -200, 2000, -30000]);
  await rejects("one person on two sheets of a month", () => sheetOf([{ employeeId: karim.id, salary: 1 }]), /already on salary sheet/);
  await rejects("cancelling an advance that was taken back", () => pay.cancelAdvance(adv.id, "x", actor), /already taken back/);
  await booksAgree();
  ok("a salary sheet books the cost, the tax, the advance taken back and what is owed, per company");
  const items = (await prisma.payrollItem.findMany({ where: { runId: run.id } })).map((i) => i.id);
  const payAll = (itemIds: string[]) => pay.paySalaries(pay.salaryPaymentSchema.parse({ runId: run.id, itemIds, date: today, method: "BANK", accountId: bank.id }), actor);
  const cash0 = await cashIn();
  const salary = await payAll(items);
  assert.deepEqual([cash0 - (await cashIn()), await bal(ACC.SALARY_PAYABLE)], [47300, 0]);
  await rejects("paying a salary twice", () => payAll([items[0]]), /already paid/);
  await rejects("cancelling a paid sheet", () => pay.cancelSalarySheet(run.id, "x", actor), /already paid/);
  await pay.cancelSalaryPayment(salary.id, "Wrong bank", actor);
  await pay.cancelSalarySheet(run.id, "Wrong bonus", actor);
  assert.deepEqual([await cashIn(), await bal(ACC.SALARY_PAYABLE), (await bal(ACC.OFFICE)) - officeBefore, await bal(ACC.SALARY_ADVANCES)], [cash0, 0, 0, 5000]);
  await pay.cancelAdvance(adv.id, "Returned", actor);
  await sheetOf([{ employeeId: karim.id, salary: 30000 }]);
  await booksAgree();
  ok("salaries are paid once; payment, sheet and advance can be taken back in that order");

  // ── Bank statement
  const lines = await rec.openLines(bank.id, now);
  assert.equal(Math.round(lines.lines.reduce((t, l) => t + l.amount, 0) * 100) / 100, lines.bookBalance);
  const firstDay = monthEnd(month(5));
  const early = await rec.openLines(bank.id, firstDay);
  const check = (date: Date, balance: number, lineIds: string[]) => rec.saveReconciliation(rec.reconciliationSchema.parse({ accountId: bank.id, date: iso(date), balance, lineIds }), actor);
  await rejects("a statement that does not match", () => check(firstDay, 99999, early.lines.map((l) => l.id)), /difference of -1\.00|difference of −1\.00/);
  const st1 = await check(firstDay, 100000, early.lines.map((l) => l.id));
  const open = await rec.openLines(bank.id, now);
  const st2 = await check(now, Math.round((lines.bookBalance - open.lines[0].amount) * 100) / 100, open.lines.slice(1).map((l) => l.id));
  assert.deepEqual((await rec.openLines(bank.id, now)).lines.map((l) => l.id), [open.lines[0].id]);
  await rejects("opening an earlier statement first", () => rec.undoReconciliation(st1.id), /later statements/);
  await rec.undoReconciliation(st2.id);
  assert.equal((await rec.openLines(bank.id, now)).lines.length, open.lines.length);
  ok("a bank statement is checked line by line; what the bank does not show yet stays open");

  // ── Closing
  const close = (closedTo: string) => closing.setClosing(closing.closingSchema.parse({ closedTo, reason: "Month end" }), actor);
  await rejects("closing today", () => close(today), /before today/);
  await close(iso(monthEnd(month(1))));
  const count = await prisma.journalEntry.count();
  await rejects("a cost in a closed month", () => rent(1, { date: iso(month(1)) }), /books are closed up to/);
  await rejects("taking back a document of a closed month", () => prisma.payrollRun.findFirstOrThrow({ where: { cancelledAt: null } }).then((r) => pay.cancelSalarySheet(r.id, "x", actor)), /books are closed/);
  assert.equal(await prisma.journalEntry.count(), count);
  if (now.getUTCDate() > 1) await rent(1);
  await close("");
  await rent(1, { date: iso(month(1)) });
  assert.equal((await closing.getClosing()).history.length, 2);
  await booksAgree();
  ok("nothing gets into closed months until they are reopened, and both are recorded");

  const flow = await fin.cashFlow(ever);
  same(flow.closing, await cashIn(), "cash flow");
  assert.ok(!flow.rows.some((r) => r.label === "Other"), "every movement has a name in the cash flow");
  ok("the cash flow explains every movement");
  console.log(`\nAll ${step} checks passed.`);
  await prisma.$disconnect();
}

main().catch((error) => {
  console.error("\nFAILED:", error);
  process.exit(1);
});
