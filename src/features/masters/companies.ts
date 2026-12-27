import { z } from "zod";
import { AppError, badRequest, notFound } from "@/lib/api/errors";
import { db, type Tx } from "@/lib/prisma/client";
import { optionalText, requiredText } from "@/lib/validation";

/**
 * Our own companies (Pharma Logics, Exim Hut, …). The one chosen on an inquiry or order is on its
 * quotation, purchase orders, challans, invoices and receipts, and its results are counted under it.
 */

/** For lists and filters. */
export const COMPANY_NAME = { select: { id: true, code: true, name: true } } as const;
/** What a printed document shows of the company it comes from. */
export const COMPANY_PRINT = { select: { id: true, code: true, name: true, address: true, registeredAddress: true, phone: true, email: true, binNo: true, logoUrl: true, isDefault: true } } as const;

export const companyRecordSchema = z.object({
  /** Short form in quotation numbers (PL/QTD/2026/001). Left out: the initials of the name. */
  code: optionalText.refine((v) => !v || /^[A-Za-z0-9]{1,8}$/.test(v), "Use 1 to 8 letters or digits for the short code"),
  name: requiredText("Company name"),
  address: optionalText,
  registeredAddress: optionalText,
  phone: optionalText,
  email: optionalText,
  binNo: optionalText,
  logoUrl: optionalText.refine((v) => !v || /^https?:\/\//.test(v) || v.startsWith("/api/"), "Use an http(s) link").optional(),
  isActive: z.boolean().default(true),
});
type CompanyInput = z.infer<typeof companyRecordSchema>;

export const listCompanies = () => db().company.findMany({ orderBy: [{ isDefault: "desc" }, { name: "asc" }] });

async function assertNewName(name: string, exceptId?: string) {
  const other = await db().company.findFirst({ where: { name: { equals: name, mode: "insensitive" }, id: { not: exceptId } }, select: { name: true } });
  if (other) throw new AppError(409, "CONFLICT", `The company ${other.name} already exists.`);
}

async function assertNewCode(code: string, exceptId?: string) {
  const other = await db().company.findFirst({ where: { code, id: { not: exceptId } }, select: { name: true } });
  if (other) throw new AppError(409, "CONFLICT", `The short code ${code} already belongs to ${other.name}.`);
}

/** "Haque International" → HI, or HI2 when that is taken. */
async function codeFor(name: string) {
  const words = name.toUpperCase().match(/[A-Z0-9]+/g) ?? ["CO"];
  const base = (words.length > 1 ? words.map((w) => w[0]).join("") : words[0].slice(0, 3)).slice(0, 6);
  const taken = new Set((await db().company.findMany({ select: { code: true } })).map((c) => c.code));
  let code = base;
  for (let n = 2; taken.has(code); n++) code = `${base}${n}`;
  return code;
}

export async function createCompany(input: CompanyInput) {
  await assertNewName(input.name);
  const code = input.code?.toUpperCase();
  if (code) await assertNewCode(code);
  return db().company.create({ data: { ...input, code: code ?? (await codeFor(input.name)) } });
}

export async function updateCompany(id: string, input: CompanyInput) {
  const current = await db().company.findUnique({ where: { id } });
  if (!current) throw notFound("Company");
  if (current.isDefault && !input.isActive) throw badRequest(`${current.name} is the main company and stays active.`);
  await assertNewName(input.name, id);
  const code = input.code?.toUpperCase() ?? current.code;
  await assertNewCode(code, id);
  return db().company.update({ where: { id }, data: { ...input, code } });
}

/** The chosen company of a new or changed document. Nothing chosen: the main company. */
export async function companyIdFor(id: string | null | undefined, client: Tx = db()): Promise<string> {
  const company = await client.company.findFirst({ where: id ? { id } : { isDefault: true }, select: { id: true, name: true, isActive: true } });
  if (!company) throw badRequest("Choose the company the order is for.");
  if (!company.isActive) throw badRequest(`${company.name} is not active. Choose another company.`);
  return company.id;
}
