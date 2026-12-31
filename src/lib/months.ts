import { z } from "zod";

/** "YYYY-MM" → first day of the month (UTC). */
export const monthField = z
  .string({ error: "Choose a month" })
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Choose a month")
  .transform((s) => new Date(`${s}-01T00:00:00Z`));

export const monthStart = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
export const monthEnd = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
export const addMonths = (d: Date, n: number) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
/** Months from the month of `from` to that of `to`; 0 = the same month. */
export const monthsBetween = (from: Date, to: Date) => (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + to.getUTCMonth() - from.getUTCMonth();
export const monthName = (d: Date | string) => new Date(d).toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
