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
  RECEIPT: "CG-RCV",
  SUPPLIER_PAYMENT: "CG-PAY",
  JOURNAL: "JV",
  /** Counter only; customers have a plain number (nextCustomerNo). */
  CUSTOMER: "CUS",
  SUPPLIER: "SUP",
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

/** Customer numbers are six digits only: 100001, 100002, … */
export async function nextCustomerNo(tx: Tx): Promise<string> {
  const seq = await tx.documentSequence.upsert({
    where: { key: DOC.CUSTOMER },
    create: { key: DOC.CUSTOMER, lastNumber: 1 },
    update: { lastNumber: { increment: 1 } },
  });
  return String(100_000 + seq.lastNumber);
}

/** Master codes without a year: SUP-00001. */
export async function nextMasterCode(tx: Tx, prefix: string): Promise<string> {
  const seq = await tx.documentSequence.upsert({
    where: { key: prefix },
    create: { key: prefix, lastNumber: 1 },
    update: { lastNumber: { increment: 1 } },
  });
  return `${prefix}-${String(seq.lastNumber).padStart(5, "0")}`;
}
