import { z } from "zod";
import { notFound } from "@/lib/api/errors";
import { MONEY_ACCOUNTS } from "@/lib/accounting";
import { supplierNoFits } from "@/lib/supplier-type";
import { DOC, nextCustomerNo, nextMasterCode, nextSupplierNo } from "@/lib/doc-no";
import { num } from "@/lib/money";
import { db, transaction } from "@/lib/prisma/client";
import { amount, optionalDate, optionalText, requiredText, uuid } from "@/lib/validation";

// ─── Customers ───────────────────────────────────────────────────────────────

export const customerSchema = z.object({
  name: requiredText("Name"),
  contactPerson: optionalText,
  phone: optionalText,
  email: optionalText,
  billingAddress: optionalText,
  deliveryAddress: optionalText,
  binNo: optionalText,
  tinNo: optionalText,
  paymentTerms: optionalText,
  creditDays: z.coerce.number().int().min(0).default(0),
  notes: optionalText,
  isActive: z.boolean().default(true),
  contacts: z
    .array(z.object({ name: requiredText("Contact name"), designation: optionalText, phone: optionalText, email: optionalText, isPrimary: z.boolean().default(false) }))
    .default([]),
});

export function listCustomers() {
  return db().customer.findMany({ orderBy: { name: "asc" } });
}

export async function getCustomer(id: string) {
  const customer = await db().customer.findUnique({ where: { id }, include: { contacts: { orderBy: { name: "asc" } } } });
  if (!customer) throw notFound("Customer");
  return customer;
}

export function createCustomer(input: z.infer<typeof customerSchema>) {
  const { contacts, ...data } = input;
  return transaction(async (tx) => tx.customer.create({ data: { ...data, code: await nextCustomerNo(tx), contacts: { create: contacts } } }));
}

export function updateCustomer(id: string, input: z.infer<typeof customerSchema>) {
  const { contacts, ...data } = input;
  return transaction(async (tx) => {
    await tx.customerContact.deleteMany({ where: { customerId: id } });
    return tx.customer.update({ where: { id }, data: { ...data, contacts: { create: contacts } } });
  });
}

// ─── Suppliers ───────────────────────────────────────────────────────────────

export const supplierSchema = z.object({
  name: requiredText("Name"),
  type: z.enum(["LOCAL", "IMPORTED"]).default("LOCAL"),
  contactPerson: optionalText,
  phone: optionalText,
  email: optionalText,
  address: optionalText,
  country: optionalText,
  paymentTerms: optionalText,
  notes: optionalText,
  isActive: z.boolean().default(true),
});

export function listSuppliers() {
  return db().supplier.findMany({ orderBy: { name: "asc" } });
}

export async function getSupplier(id: string) {
  const supplier = await db().supplier.findUnique({ where: { id } });
  if (!supplier) throw notFound("Supplier");
  return supplier;
}

export function createSupplier(input: z.infer<typeof supplierSchema>) {
  return transaction(async (tx) => tx.supplier.create({ data: { ...input, code: await nextSupplierNo(tx, input.type) } }));
}

/** The number stays as it is on old papers, unless a new one of the supplier's type is asked for. */
export const supplierUpdateSchema = supplierSchema.extend({ type: z.enum(["LOCAL", "IMPORTED"]).optional(), newNumber: z.boolean().default(false) });

export function updateSupplier(id: string, { newNumber, ...input }: z.infer<typeof supplierUpdateSchema>) {
  return transaction(async (tx) => {
    const saved = await tx.supplier.update({ where: { id }, data: input });
    if (!newNumber || supplierNoFits(saved)) return saved;
    return tx.supplier.update({ where: { id }, data: { code: await nextSupplierNo(tx, saved.type) } });
  });
}

// ─── Products (gift catalogue) ───────────────────────────────────────────────

export const productSchema = z.object({
  sku: optionalText,
  name: requiredText("Name"),
  category: optionalText,
  brand: optionalText,
  unit: z.string().trim().min(1).default("pcs"),
  description: optionalText,
  specifications: optionalText,
  brandingOptions: optionalText,
  imageUrl: optionalText.refine((v) => !v || /^https?:\/\//.test(v) || v.startsWith("/api/"), "Use an http(s) link"),
  standardCost: amount.default(0),
  sellingPrice: amount.default(0),
  isActive: z.boolean().default(true),
});

export async function listProducts() {
  const [products, stock] = await Promise.all([
    db().product.findMany({ orderBy: { name: "asc" } }),
    db().stockMove.groupBy({ by: ["productId"], _sum: { qty: true } }),
  ]);
  const onHand = new Map(stock.map((s) => [s.productId, num(s._sum.qty)]));
  return products.map((p) => ({ ...p, onHand: onHand.get(p.id) ?? 0 }));
}

export async function getProduct(id: string) {
  const product = await db().product.findUnique({
    where: { id },
    include: { supplierPrices: { orderBy: { createdAt: "desc" }, include: { supplier: { select: { id: true, name: true, code: true } } } } },
  });
  if (!product) throw notFound("Product");
  return product;
}

export function createProduct(input: z.infer<typeof productSchema>) {
  return transaction(async (tx) =>
    tx.product.create({ data: { ...input, sku: input.sku ?? (await nextMasterCode(tx, DOC.PRODUCT)) } }),
  );
}

export function updateProduct(id: string, input: z.infer<typeof productSchema>) {
  const { sku, ...rest } = input;
  return db().product.update({ where: { id }, data: { ...rest, ...(sku ? { sku } : {}) } });
}

export const supplierPriceSchema = z.object({
  supplierId: uuid,
  price: amount,
  currency: z.string().trim().min(3).max(3).default("BDT"),
  exchangeRate: z.coerce.number().positive().default(1),
  minQty: z.coerce.number().min(0).nullish(),
  leadTimeDays: z.coerce.number().int().min(0).nullish(),
  isPreferred: z.boolean().default(false),
  validUntil: optionalDate,
  notes: optionalText,
});

export function addSupplierPrice(productId: string, input: z.infer<typeof supplierPriceSchema>) {
  return db().productSupplierPrice.create({ data: { ...input, productId } });
}

/** What each customer was quoted and sold for this product, newest first. */
export async function customerPricingHistory(productId: string) {
  const [quoted, ordered] = await Promise.all([
    db().giftQuotationItem.findMany({
      where: { productId },
      orderBy: { quotation: { date: "desc" } },
      take: 100,
      select: {
        qty: true,
        unitPrice: true,
        unitCost: true,
        marginPct: true,
        quotation: { select: { id: true, no: true, revision: true, date: true, status: true, customer: { select: { id: true, name: true } } } },
      },
    }),
    db().giftOrderItem.findMany({
      where: { productId },
      orderBy: { order: { date: "desc" } },
      take: 100,
      select: { qty: true, unitPrice: true, estUnitCost: true, order: { select: { id: true, no: true, date: true, customer: { select: { id: true, name: true } } } } },
    }),
  ]);
  return { quoted, ordered };
}

// ─── Warehouses ──────────────────────────────────────────────────────────────

export const warehouseSchema = z.object({
  /** Left out: the next number. */
  code: optionalText,
  name: requiredText("Name"),
  address: optionalText,
  isActive: z.boolean().default(true),
});

export function listWarehouses() {
  return db().warehouse.findMany({ orderBy: { name: "asc" } });
}

export function createWarehouse(input: z.infer<typeof warehouseSchema>) {
  return transaction(async (tx) => tx.warehouse.create({ data: { ...input, code: input.code ?? (await nextMasterCode(tx, DOC.WAREHOUSE)) } }));
}

export function updateWarehouse(id: string, input: z.infer<typeof warehouseSchema>) {
  const { code, ...rest } = input;
  return db().warehouse.update({ where: { id }, data: { ...rest, ...(code ? { code } : {}) } });
}

/** Small lists for pickers on every form. */
export async function lookups() {
  const [customers, suppliers, products, warehouses, users, moneyAccounts, companies] = await Promise.all([
    db().customer.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, code: true, name: true, creditDays: true, deliveryAddress: true, contactPerson: true } }),
    db().supplier.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, code: true, name: true, type: true } }),
    db().product.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, sku: true, name: true, unit: true, category: true, standardCost: true, sellingPrice: true } }),
    db().warehouse.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, code: true, name: true } }),
    db().user.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db().account.findMany({ where: { ...MONEY_ACCOUNTS, isActive: true }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true, accountNo: true, allowOverdraft: true } }),
    db().company.findMany({ where: { isActive: true }, orderBy: [{ isDefault: "desc" }, { name: "asc" }], select: { id: true, code: true, name: true } }),
  ]);
  return { customers, suppliers, products, warehouses, users, moneyAccounts, companies };
}
