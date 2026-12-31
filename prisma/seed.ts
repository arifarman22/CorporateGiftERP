/**
 * First-run data: chart of accounts (system accounts every module posts to), the main
 * warehouse, settings and the owner login. Safe to run again: existing rows are kept.
 *
 *   npm run db:seed        (uses DATABASE_URL, SEED_ADMIN_PHONE, SEED_ADMIN_PASSWORD)
 */
import "dotenv/config";
import * as argon2 from "argon2";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type AccountType } from "../src/generated/prisma/client";
import { DEFAULT_COMPANY, DEFAULT_GIFTS } from "../src/features/admin/settings";

type Row = { code: string; name: string; type: AccountType; group?: boolean; parent?: string };

/** Groups and system accounts. Codes in src/lib/accounting.ts (ACC) must exist here. */
export const CHART: Row[] = [
  { code: "1000", name: "Assets", type: "ASSET", group: true },
  { code: "1100", name: "Cash and bank", type: "ASSET", group: true, parent: "1000" },
  { code: "1110", name: "Cash in hand", type: "ASSET", parent: "1100" },
  { code: "1120", name: "Bank accounts", type: "ASSET", parent: "1100" },
  { code: "1130", name: "Mobile banking (bKash / Nagad)", type: "ASSET", parent: "1100" },
  { code: "1200", name: "Accounts receivable", type: "ASSET", parent: "1000" },
  { code: "1300", name: "Inventory", type: "ASSET", parent: "1000" },
  { code: "1410", name: "VAT kept back by customers (VDS)", type: "ASSET", parent: "1000" },
  { code: "1420", name: "Advance income tax kept back by customers (AIT)", type: "ASSET", parent: "1000" },
  { code: "1430", name: "Salary advances to employees", type: "ASSET", parent: "1000" },
  { code: "1500", name: "Fixed assets", type: "ASSET", parent: "1000" },
  { code: "1590", name: "Accumulated depreciation", type: "ASSET", parent: "1000" },
  { code: "2000", name: "Liabilities", type: "LIABILITY", group: true },
  { code: "2100", name: "Accounts payable", type: "LIABILITY", parent: "2000" },
  { code: "2200", name: "VAT payable (output tax)", type: "LIABILITY", parent: "2000" },
  { code: "2300", name: "Customer advances", type: "LIABILITY", parent: "2000" },
  { code: "2400", name: "Salary payable", type: "LIABILITY", parent: "2000" },
  { code: "2500", name: "Salary tax payable", type: "LIABILITY", parent: "2000" },
  { code: "3000", name: "Equity", type: "EQUITY", group: true },
  { code: "3100", name: "Owner's capital", type: "EQUITY", parent: "3000" },
  { code: "3200", name: "Retained earnings", type: "EQUITY", parent: "3000" },
  { code: "4000", name: "Income", type: "INCOME", group: true },
  { code: "4100", name: "Sales", type: "INCOME", parent: "4000" },
  { code: "4190", name: "Sales returns and allowances", type: "INCOME", parent: "4000" },
  { code: "5000", name: "Expenses", type: "EXPENSE", group: true },
  { code: "5100", name: "Cost of goods sold", type: "EXPENSE", parent: "5000" },
  { code: "5110", name: "Direct costs (printing, branding, packaging, freight, customs)", type: "EXPENSE", parent: "5000" },
  { code: "5120", name: "Sample costs", type: "EXPENSE", parent: "5000" },
  { code: "5200", name: "Operating expenses", type: "EXPENSE", parent: "5000" },
  { code: "5210", name: "Office expenses (rent, salary, bills)", type: "EXPENSE", parent: "5000" },
  { code: "5300", name: "Depreciation", type: "EXPENSE", parent: "5000" },
  { code: "5310", name: "Loss (or gain) on sale of assets", type: "EXPENSE", parent: "5000" },
];

export async function seed(prisma: PrismaClient, admin: { phone: string; password: string; name?: string }) {
  for (const row of CHART) {
    const parent = row.parent ? await prisma.account.findUnique({ where: { code: row.parent } }) : null;
    await prisma.account.upsert({
      where: { code: row.code },
      create: { code: row.code, name: row.name, type: row.type, isGroup: !!row.group, isSystem: true, parentId: parent?.id },
      update: { isSystem: true },
    });
  }
  await prisma.warehouse.upsert({ where: { code: "MAIN" }, create: { code: "MAIN", name: "Main warehouse" }, update: {} });
  // The migration makes the main company; this is for a database set up without it.
  if (!(await prisma.company.findFirst({ where: { isDefault: true } }))) await prisma.company.create({ data: { ...DEFAULT_COMPANY, code: "PL", isDefault: true } });
  await prisma.setting.upsert({ where: { key: "gifts" }, create: { key: "gifts", value: DEFAULT_GIFTS }, update: {} });
  const existing = await prisma.user.findUnique({ where: { phone: admin.phone } });
  if (!existing) {
    await prisma.user.create({ data: { name: admin.name ?? "Owner", phone: admin.phone, role: "OWNER", passwordHash: await argon2.hash(admin.password) } });
  }
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const phone = process.env.SEED_ADMIN_PHONE;
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!phone || !password) throw new Error("Set SEED_ADMIN_PHONE and SEED_ADMIN_PASSWORD");
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  await seed(prisma, { phone, password });
  await prisma.$disconnect();
  console.log(`Seeded. Sign in with ${phone}.`);
}

if (process.argv[1]?.endsWith("seed.ts")) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
