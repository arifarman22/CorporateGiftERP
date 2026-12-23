import { z } from "zod";
import { db, type Tx } from "@/lib/prisma/client";
import { optionalText } from "@/lib/validation";

export const companySchema = z.object({
  name: z.string().trim().min(1, "Company name is required"),
  address: optionalText,
  phone: optionalText,
  email: optionalText,
  binNo: optionalText,
});

/** Corporate Gifts rules management decides (proposal §12.3 approval limits). */
export const giftsSettingsSchema = z.object({
  /** Quotations with any line below this gross margin need owner / GM approval. */
  minMarginPct: z.coerce.number().min(0).max(99),
  defaultMarginPct: z.coerce.number().min(0).max(99),
  defaultVatPct: z.coerce.number().min(0).max(100),
  quotationValidityDays: z.coerce.number().int().min(1).max(365),
  /** Purchase orders above this amount need approval before they are sent to the supplier. 0 = never. */
  poApprovalLimit: z.coerce.number().min(0),
  defaultTerms: optionalText,
});

export type CompanySettings = z.infer<typeof companySchema>;
export type GiftsSettings = z.infer<typeof giftsSettingsSchema>;

export const DEFAULT_COMPANY: CompanySettings = { name: "Pharma Logics", address: null, phone: null, email: null, binNo: null };
export const DEFAULT_GIFTS: GiftsSettings = {
  minMarginPct: 15,
  defaultMarginPct: 25,
  defaultVatPct: 0,
  quotationValidityDays: 15,
  poApprovalLimit: 0,
  defaultTerms: "Prices are in BDT. 50% advance with the order, balance on delivery. Delivery within the agreed date after artwork approval.",
};

/** Pass the transaction when reading inside one, so the read does not wait for a second connection. */
async function read<T>(key: string, fallback: T, tx?: Tx): Promise<T> {
  const row = await (tx ?? db()).setting.findUnique({ where: { key } });
  return row ? { ...fallback, ...(row.value as object) } : fallback;
}

export const getCompany = (tx?: Tx) => read("company", DEFAULT_COMPANY, tx);
export const getGiftsSettings = (tx?: Tx) => read("gifts", DEFAULT_GIFTS, tx);

export async function saveSettings(input: { company: CompanySettings; gifts: GiftsSettings }) {
  await db().$transaction([
    db().setting.upsert({ where: { key: "company" }, create: { key: "company", value: input.company }, update: { value: input.company } }),
    db().setting.upsert({ where: { key: "gifts" }, create: { key: "gifts", value: input.gifts }, update: { value: input.gifts } }),
  ]);
  return input;
}
