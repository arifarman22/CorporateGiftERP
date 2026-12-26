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

/** "" or null = not set (0 is a real limit: only sales at a loss). */
const optionalPct = z.preprocess((v) => (v === "" || v === undefined ? null : v), z.union([z.null(), z.coerce.number().min(0).max(99)]));

/** Corporate Gifts rules management decides (proposal §12.3 approval limits). */
export const giftsSettingsSchema = z
  .object({
    /** Quotations with any line below this gross margin need approval, first by the business manager. */
    minMarginPct: z.coerce.number().min(0).max(99),
    /** Below these margins the general manager, then the owner, must approve too. Empty = level not used. */
    gmMarginPct: optionalPct,
    ownerMarginPct: optionalPct,
    /** Stages every quotation passes, whatever its margin: 0 = none, 1 = business manager, 2 = + general manager, 3 = + owner. */
    quotationStages: z.coerce.number().int().min(0).max(3).default(2),
    defaultMarginPct: z.coerce.number().min(0).max(99),
    defaultVatPct: z.coerce.number().min(0).max(100),
    quotationValidityDays: z.coerce.number().int().min(1).max(365),
    /** Purchase orders above this amount need the business manager's approval. 0 = never. */
    poApprovalLimit: z.coerce.number().min(0),
    /** Above these amounts the general manager, then the owner, must approve too. 0 = level not used. */
    poGmLimit: z.coerce.number().min(0).default(0),
    poOwnerLimit: z.coerce.number().min(0).default(0),
    defaultTerms: optionalText,
    /** Advance income tax customers keep back from their payments; only forecasts use it. */
    aitPct: z.coerce.number().min(0).max(99).default(5),
  })
  .superRefine((g, ctx) => {
    const fail = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (g.gmMarginPct !== null && g.gmMarginPct > g.minMarginPct) fail("gmMarginPct", "The general manager margin cannot be above the minimum margin.");
    if (g.ownerMarginPct !== null && g.ownerMarginPct > (g.gmMarginPct ?? g.minMarginPct)) fail("ownerMarginPct", "The owner margin cannot be above the margins of the lower levels.");
    if (g.poGmLimit && g.poGmLimit < g.poApprovalLimit) fail("poGmLimit", "The general manager limit cannot be under the business manager limit.");
    if (g.poOwnerLimit && g.poOwnerLimit < Math.max(g.poApprovalLimit, g.poGmLimit)) fail("poOwnerLimit", "The owner limit cannot be under the limits of the lower levels.");
  });

export type CompanySettings = z.infer<typeof companySchema>;
export type GiftsSettings = z.infer<typeof giftsSettingsSchema>;

export const DEFAULT_COMPANY: CompanySettings = { name: "Pharma Logics", address: null, phone: null, email: null, binNo: null };
export const DEFAULT_GIFTS: GiftsSettings = {
  minMarginPct: 15,
  gmMarginPct: 10,
  ownerMarginPct: 5,
  quotationStages: 2,
  defaultMarginPct: 25,
  defaultVatPct: 0,
  quotationValidityDays: 15,
  poApprovalLimit: 0,
  poGmLimit: 0,
  poOwnerLimit: 0,
  aitPct: 5,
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
