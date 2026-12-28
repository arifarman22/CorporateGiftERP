/**
 * Who may do what (proposal §6: view, create, edit, delete, approve and financial access,
 * by module). The same table is used by the API (src/lib/auth/actor.ts) and the menus.
 */

export const ROLES = [
  "OWNER",
  "GENERAL_MANAGER",
  "BUSINESS_MANAGER",
  "PROCUREMENT_OFFICER",
  "INVENTORY_OFFICER",
  "ACCOUNTS_OFFICER",
  "SALES_OFFICER",
  "TRANSPORT_COORDINATOR",
  "CNF_COORDINATOR",
  "TENDER_OFFICER",
  "EXPORT_OFFICER",
] as const;
export type RoleName = (typeof ROLES)[number];

export const ROLE_LABELS: Record<RoleName, string> = {
  OWNER: "Owner / Super Admin",
  GENERAL_MANAGER: "General Manager",
  BUSINESS_MANAGER: "Business Manager",
  PROCUREMENT_OFFICER: "Procurement Officer",
  INVENTORY_OFFICER: "Inventory Officer",
  ACCOUNTS_OFFICER: "Accounts Officer",
  SALES_OFFICER: "Sales Officer",
  TRANSPORT_COORDINATOR: "Transport Coordinator",
  CNF_COORDINATOR: "C&F Coordinator",
  TENDER_OFFICER: "Tender Officer",
  EXPORT_OFFICER: "Export Officer",
};

/**
 * Features:
 * - gifts: Corporate Gifts inquiries, sourcing, quotations, samples, orders
 * - purchase: purchase orders, goods receipts
 * - inventory: warehouses, stock, delivery challans
 * - masters: customers, suppliers, product catalogue
 * - finance: ledger, invoices, receipts, payments, financial reports (restricted)
 * - profit: cost and profit figures of orders
 * - admin: users and settings
 */
export const FEATURES = ["gifts", "purchase", "inventory", "masters", "finance", "profit", "admin"] as const;
export type Feature = (typeof FEATURES)[number];
export type Action = "view" | "create" | "edit" | "delete" | "approve";
export type Permission = `${Feature}:${Action}` | "authenticated";

const ALL: Action[] = ["view", "create", "edit", "delete", "approve"];
const WRITE: Action[] = ["view", "create", "edit"];
const VIEW: Action[] = ["view"];

type Matrix = Partial<Record<Feature, Action[]>>;

const MATRIX: Record<RoleName, Matrix> = {
  OWNER: Object.fromEntries(FEATURES.map((f) => [f, ALL])),
  GENERAL_MANAGER: Object.fromEntries(FEATURES.map((f) => [f, ALL])),
  BUSINESS_MANAGER: { gifts: ALL, purchase: ALL, inventory: WRITE, masters: ALL, finance: VIEW, profit: VIEW },
  PROCUREMENT_OFFICER: { gifts: WRITE, purchase: WRITE, inventory: VIEW, masters: WRITE },
  INVENTORY_OFFICER: { gifts: VIEW, purchase: ["view", "edit"], inventory: ALL, masters: VIEW },
  ACCOUNTS_OFFICER: { gifts: VIEW, purchase: VIEW, inventory: VIEW, masters: VIEW, finance: WRITE, profit: VIEW },
  SALES_OFFICER: { gifts: WRITE, inventory: VIEW, masters: ["view", "create"] },
  TRANSPORT_COORDINATOR: { masters: VIEW },
  CNF_COORDINATOR: { masters: VIEW },
  TENDER_OFFICER: { masters: VIEW },
  EXPORT_OFFICER: { masters: VIEW },
};

/** Management roles that can be asked for an authenticator code (blueprint §07). The owner chooses which: src/lib/auth/two-factor-roles.ts */
export const TWO_FACTOR_ROLES = ["OWNER", "GENERAL_MANAGER", "BUSINESS_MANAGER"] as const satisfies readonly RoleName[];
export type TwoFactorRole = (typeof TWO_FACTOR_ROLES)[number];

export function can(role: string, permission: Permission): boolean {
  if (permission === "authenticated") return true;
  const [feature, action] = permission.split(":") as [Feature, Action];
  return MATRIX[role as RoleName]?.[feature]?.includes(action) ?? false;
}

/** Every permission a role holds, for the client (menus and buttons). */
export function permissionsOf(role: string): Permission[] {
  const matrix = MATRIX[role as RoleName] ?? {};
  return Object.entries(matrix).flatMap(([feature, actions]) => actions!.map((a) => `${feature}:${a}` as Permission));
}
