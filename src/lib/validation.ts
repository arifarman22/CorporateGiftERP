import { z } from "zod";

/** "YYYY-MM-DD" → Date at UTC midnight (what a @db.Date column stores). */
export const dateField = z
  .string({ error: "Enter a date" })
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a date")
  .transform((s) => new Date(`${s}T00:00:00Z`));

/** Optional date: "", null or missing → null. */
export const optionalDate = z
  .union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date")])
  .nullish()
  .transform((s) => (s ? new Date(`${s}T00:00:00Z`) : null));

/** Optional text: trimmed, "" or missing → null. (.nullish() so the key itself may be absent.) */
export const optionalText = z
  .string()
  .nullish()
  .transform((s) => (s && s.trim() ? s.trim() : null));

export const requiredText = (label: string) => z.string({ error: `${label} is required` }).trim().min(1, `${label} is required`);

export const amount = z.coerce.number({ error: "Enter a number" }).min(0, "Cannot be negative");
export const positiveQty = z.coerce.number({ error: "Enter a quantity" }).positive("Must be more than 0");
export const uuid = z.uuid({ error: "Choose a value" });
export const optionalUuid = z
  .union([z.literal(""), z.uuid()])
  .nullish()
  .transform((s) => s || null);

/** Today's date in Bangladesh as "YYYY-MM-DD" (default for document dates). */
export function todayIso(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());
}

/** A @db.Date value (or ISO string) → "YYYY-MM-DD" for date inputs. */
export function toDateInput(value: Date | string | null | undefined): string {
  if (!value) return "";
  return (typeof value === "string" ? value : value.toISOString()).slice(0, 10);
}
