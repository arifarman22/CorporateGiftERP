import { z } from "zod";
import { db, type Tx } from "@/lib/prisma/client";
import { COMPANY_PRINT } from "@/features/masters/companies";
import { badRequest } from "@/lib/api/errors";
import { signerLabel, type ApprovalStage } from "@/lib/approval-levels";
import { can, ROLE_LABELS, type Permission, type RoleName } from "@/lib/permissions";
import { optionalText } from "@/lib/validation";

export const companySchema = z.object({
  name: z.string().trim().min(1, "Company name is required"),
  address: optionalText,
  /** Second address in the footer of the quotation. */
  registeredAddress: optionalText,
  phone: optionalText,
  email: optionalText,
  binNo: optionalText,
});

/** The approval stages in their order. No stages = nothing needs approval. */
const stages = (view: Permission, what: string, max: number) =>
  z
    .array(
      z.object({
        name: optionalText,
        role: z.enum(Object.keys(ROLE_LABELS) as [RoleName, ...RoleName[]]).nullable(),
        userId: z.uuid().nullable(),
        /** null = always (0 is a real limit: only sales at a loss, or every purchase). */
        limit: z.union([z.null(), z.coerce.number().min(0).max(max)]),
      }),
    )
    .max(10, "Use at most 10 stages.")
    .superRefine((list, ctx) => {
      const seen = new Set<string>();
      list.forEach((s, i) => {
        const fail = (message: string) => ctx.addIssue({ code: "custom", path: [i], message: `${what} stage ${i + 1}: ${message}` });
        if (!s.role === !s.userId) return fail("choose who approves.");
        if (s.role && !can(s.role, view)) fail(`the ${ROLE_LABELS[s.role]} cannot open this document.`);
        const who = s.userId ?? s.role!;
        if (seen.has(who)) fail("this approver already has a stage.");
        seen.add(who);
      });
    });

/** Corporate Gifts rules management decides (proposal §12.3 approval limits). */
export const giftsSettingsSchema = z
  .object({
    /** Prices below this gross margin are marked, and only someone who can sign its stages accepts a PO or a direct order with them. */
    minMarginPct: z.coerce.number().min(0).max(99),
    quotationApproval: stages("gifts:view", "Quotation", 99),
    /** After the release by the person who gives the PO. */
    poApproval: stages("purchase:view", "Purchase order", 1e12),
    /** Corrections of saved payments and receipts. */
    paymentApproval: stages("finance:view", "Payment change", 1e12),
    /** Releasing an order drafts its purchase orders from the chosen supplier offers. */
    autoPurchase: z.boolean().default(true),
    /** A delivery challan makes the invoice for what was delivered. */
    autoInvoice: z.boolean().default(true),
    /** How a new quotation is priced at first: markup on the cost, or margin on the price. */
    defaultPricingMethod: z.enum(["MARKUP", "MARGIN"]).default("MARKUP"),
    /** The profit % used with it. */
    defaultMarginPct: z.coerce.number().min(0).max(1000),
    defaultVatPct: z.coerce.number().min(0).max(100),
    quotationValidityDays: z.coerce.number().int().min(1).max(365),
    defaultTerms: optionalText,
    /** Advance income tax customers keep back from their payments; only forecasts use it. */
    aitPct: z.coerce.number().min(0).max(99).default(5),
  })
  .refine((g) => g.defaultPricingMethod === "MARKUP" || g.defaultMarginPct < 100, { message: "A margin must be under 100%.", path: ["defaultMarginPct"] });

export type CompanySettings = z.infer<typeof companySchema>;
export type GiftsSettings = z.infer<typeof giftsSettingsSchema>;

const stage = (role: RoleName, limit: number | null = null, name: string | null = null): ApprovalStage => ({ name, role, userId: null, limit });

export const DEFAULT_COMPANY: CompanySettings = { name: "Pharma Logics", address: null, registeredAddress: null, phone: null, email: null, binNo: null };
export const DEFAULT_GIFTS: GiftsSettings = {
  minMarginPct: 15,
  quotationApproval: [stage("BUSINESS_MANAGER"), stage("GENERAL_MANAGER"), stage("OWNER", 5)],
  poApproval: [stage("ACCOUNTS_OFFICER", null, "Accounts check"), stage("OWNER", null, "Final approval")],
  paymentApproval: [stage("GENERAL_MANAGER")],
  autoPurchase: true,
  autoInvoice: true,
  defaultPricingMethod: "MARKUP",
  defaultMarginPct: 20,
  defaultVatPct: 0,
  quotationValidityDays: 15,
  aitPct: 5,
  defaultTerms: [
    "Validity Clause: Price is valid for only {days} days from the date of quotation.",
    "Vat-Taxes: Applicable taxes as per govt. rules will be applicable.",
    'Payment System: All payments will be made by A/C Payee cheque in favor of "{company}".',
    "Delivery Period: Within 10-15 working days from the date of received Purchase Order.",
  ].join("\n"),
};

/** The main one of our companies. The others are under CRM & Masters › Our Companies. */
export const getCompany = async () => (await db().company.findFirst({ where: { isDefault: true }, ...COMPANY_PRINT })) ?? DEFAULT_COMPANY;

/** Settings saved before stages could be arranged had one limit for each of the three managers. */
interface OldLimits {
  minMarginPct: number;
  gmMarginPct?: number | null;
  ownerMarginPct?: number | null;
  quotationStages?: number;
  poApprovalLimit?: number;
  poGmLimit?: number;
  poOwnerLimit?: number;
}
function stagesFromOldLimits(old: OldLimits): Pick<GiftsSettings, "quotationApproval" | "poApproval"> {
  const fixed = old.quotationStages ?? 2;
  const roles = ["BUSINESS_MANAGER", "GENERAL_MANAGER", "OWNER"] as const;
  const margins = [old.minMarginPct, old.gmMarginPct === undefined ? 10 : old.gmMarginPct, old.ownerMarginPct === undefined ? 5 : old.ownerMarginPct];
  const amounts = [old.poApprovalLimit, old.poGmLimit, old.poOwnerLimit];
  return {
    quotationApproval: roles.flatMap((role, i) => (i < fixed ? [stage(role)] : margins[i] === null ? [] : [stage(role, margins[i])])),
    poApproval: roles.flatMap((role, i) => (amounts[i] ? [stage(role, amounts[i])] : [])),
  };
}

/** Pass the transaction when reading inside one, so the read does not wait for a second connection. */
export async function getGiftsSettings(tx?: Tx): Promise<GiftsSettings> {
  const row = await (tx ?? db()).setting.findUnique({ where: { key: "gifts" } });
  if (!row) return DEFAULT_GIFTS;
  const saved = { ...DEFAULT_GIFTS, ...(row.value as object) };
  return "quotationApproval" in (row.value as object) ? saved : { ...saved, ...stagesFromOldLimits(saved as unknown as OldLimits) };
}

/** A person given a stage must be able to open the document. */
async function checkPeople(stages: ApprovalStage[], view: Permission) {
  const ids = stages.flatMap((s) => s.userId ?? []);
  if (!ids.length) return;
  const people = await db().user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, role: true, isActive: true } });
  for (const id of ids) {
    const p = people.find((x) => x.id === id);
    if (!p?.isActive) throw badRequest(`${p?.name ?? "A chosen approver"} is not an active user.`);
    if (!can(p.role, view)) throw badRequest(`${signerLabel({ role: p.role, userId: id, userName: p.name })} (${ROLE_LABELS[p.role]}) cannot open ${view === "gifts:view" ? "quotations" : view === "purchase:view" ? "purchase orders" : "payments"}. Choose someone else or change their role.`);
  }
}

export async function saveSettings(input: { company: CompanySettings; gifts: GiftsSettings }) {
  await checkPeople(input.gifts.quotationApproval, "gifts:view");
  await checkPeople(input.gifts.poApproval, "purchase:view");
  await checkPeople(input.gifts.paymentApproval, "finance:view");
  await db().$transaction([
    db().company.updateMany({ where: { isDefault: true }, data: input.company }),
    db().setting.upsert({ where: { key: "gifts" }, create: { key: "gifts", value: input.gifts }, update: { value: input.gifts } }),
  ]);
  return input;
}
