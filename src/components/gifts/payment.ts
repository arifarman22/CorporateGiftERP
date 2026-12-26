import { humanize } from "@/components/erp/kit";

/** "50% paid", "Paid", "Unpaid" or "Not invoiced", for the payments of a sales order. */
export const paymentLabel = (b: { paymentStatus: string; paidPct: number }) => (b.paymentStatus === "PARTIALLY_PAID" ? `${b.paidPct}% paid` : humanize(b.paymentStatus));
