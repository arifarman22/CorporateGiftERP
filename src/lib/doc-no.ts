import type { Tx } from "@/lib/prisma/client";

/**
 * Document prefixes. Every business has its own numbering (rule 1): Corporate Gifts
 * documents start with CG-, shared ones (journal) with their own code.
 */
export const DOC = {
  INQUIRY: "CG-INQ",
  QUOTATION: "CG-QT",
  SAMPLE: "CG-SMP",
  ORDER: "CG-SO",
  PURCHASE_ORDER: "CG-PO",
  GOODS_RECEIPT: "CG-GRN",
  EXPENSE: "CG-EXP",
  DELIVERY: "CG-DC",
  INVOICE: "CG-INV",
  BILL: "CG-BILL",
  RECEIPT: "CG-RCV",
  SUPPLIER_PAYMENT: "CG-PAY",
  OFFICE_EXPENSE: "CG-OFF",
  TRANSFER: "CG-TRF",
  REFUND: "CG-REF",
  ASSET: "FA",
  SALARY_SHEET: "SAL",
  SALARY_PAYMENT: "SAL-PAY",
  SALARY_ADVANCE: "SAL-ADV",
  JOURNAL: "JV",
  /** Counter only; customers have a plain number (nextCustomerNo). */
  CUSTOMER: "CUS",
  /** Counters only; suppliers have a plain number (nextSupplierNo). */
  LOCAL_SUPPLIER: "SUP-LOCAL",
  IMPORTED_SUPPLIER: "SUP-IMPORTED",
  WAREHOUSE: "WH",
  PRODUCT: "GFT",
} as const;

/** Year of a date in Bangladesh time (documents dated 31 Dec 23:30 UTC are already next year there). */
function dhakaYear(date: Date): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", year: "2-digit" }).format(date);
}

/**
 * Issues the next number for a prefix inside the caller's transaction: CG-INQ-26-00001.
 * The counter row is locked by the upsert, so two saves can never get the same number.
 */
export async function nextDocNo(tx: Tx, prefix: string, date: Date = new Date()): Promise<string> {
  const key = `${prefix}-${dhakaYear(date)}`;
  const seq = await tx.documentSequence.upsert({
    where: { key },
    create: { key, lastNumber: 1 },
    update: { lastNumber: { increment: 1 } },
  });
  return `${key}-${String(seq.lastNumber).padStart(5, "0")}`;
}

async function nextNumber(tx: Tx, key: string) {
  return (await tx.documentSequence.upsert({ where: { key }, create: { key, lastNumber: 1 }, update: { lastNumber: { increment: 1 } } })).lastNumber;
}

/** Customer numbers are six digits only: 100001, 100002, … */
export const nextCustomerNo = async (tx: Tx) => String(100_000 + (await nextNumber(tx, DOC.CUSTOMER)));
/** Supplier numbers tell where they are: local 10001, 10002, …; imported 20001, 20002, … */
export const nextSupplierNo = async (tx: Tx, type: "LOCAL" | "IMPORTED") =>
  String(type === "IMPORTED" ? 20_000 + (await nextNumber(tx, DOC.IMPORTED_SUPPLIER)) : 10_000 + (await nextNumber(tx, DOC.LOCAL_SUPPLIER)));

/** Master codes without a year: GFT-00001. */
export async function nextMasterCode(tx: Tx, prefix: string): Promise<string> {
  return `${prefix}-${String(await nextNumber(tx, prefix)).padStart(5, "0")}`;
}
