import { Boxes, Building2, Gift, Landmark, Settings, ShoppingBag, ShoppingCart, Truck, Users, Warehouse, Gavel, Ship } from "lucide-react";
import type { Business } from "@/generated/prisma/client";
import { businessInfo } from "@/lib/business";
import { can } from "@/lib/permissions";
import type { Breadcrumb, NavLink, NavRoute, Workspace } from "./types";

const giftsWorkspace: Workspace = {
  id: "gifts",
  label: "RFQ Management",
  icon: Gift,
  href: "/gifts",
  description: "Inquiry → sourcing → costing → quotation → order → delivery → invoice → profit.",
  status: "active",
  permission: "gifts:view",
  shortcuts: [
    { label: "Reminders", href: "/gifts/reminders" },
    { label: "Inquiries", href: "/gifts/inquiries" },
    { label: "Quotations", href: "/gifts/quotations" },
    { label: "Sales Orders", href: "/gifts/orders" },
    { label: "New Order without RFQ", href: "/gifts/orders/new", permission: "gifts:create" },
    { label: "Order Profitability", href: "/gifts/reports/profitability", permission: "profit:view" },
  ],
  cards: [
    {
      label: "Inquiries & Quotations",
      links: [
        { label: "Inquiries", href: "/gifts/inquiries", description: "Customer requirements, sourcing and costing", keywords: ["rfq", "request", "sourcing", "costing"] },
        { label: "Quotations", href: "/gifts/quotations", description: "Versions, approvals and PDF quotations" },
        { label: "Samples", href: "/gifts/samples", description: "Requested, received, approved or rejected" },
        { label: "Reminders", href: "/gifts/reminders", description: "Follow-ups, deliveries, bills and payments due", keywords: ["due", "overdue", "follow-up", "late"] },
      ],
    },
    {
      label: "Fulfilment",
      links: [
        { label: "Sales Orders", href: "/gifts/orders", description: "Procurement, reservations, delivery and billing", keywords: ["so", "direct order", "without rfq", "release", "po"] },
        { label: "Delivery Challans", href: "/gifts/deliveries", description: "Partial and full deliveries", keywords: ["challan", "dc"] },
        { label: "Invoices", href: "/gifts/invoices", description: "Customer invoices", permission: "finance:view" },
        { label: "Bill Submission", href: "/gifts/bills", description: "Bills to give to customers, and who received them", keywords: ["submit bill", "bill paper", "billing"], permission: "finance:view" },
        { label: "Credit Notes", href: "/gifts/credit-notes", description: "Returns and price corrections", permission: "finance:view" },
      ],
    },
    {
      label: "Reports",
      links: [
        { label: "Customer Report", href: "/gifts/reports/customer", description: "Everything about one customer: RFQs, orders, challans, invoices, payments, dues", keywords: ["client", "statement", "dues", "all data"] },
        { label: "Daily Quotation Report", href: "/gifts/reports/daily", description: "Inquiries received and quotations sent on a day", keywords: ["today", "rfq", "submitted"] },
        { label: "Inquiry Results", href: "/gifts/reports/inquiries", description: "Won, lost and pending per employee and customer, and why inquiries are lost", keywords: ["rfq", "lost", "conversion", "win rate", "employee"] },
        { label: "Targets & Condition", href: "/gifts/reports/targets", description: "Monthly targets and how the business stands", keywords: ["goal", "good", "bad", "score"], permission: "profit:view" },
        { label: "Order Profitability", href: "/gifts/reports/profitability", description: "Weekly, monthly and PO-wise cost and profit or loss", keywords: ["weekly", "monthly", "loss"], permission: "profit:view" },
        { label: "Best & Lost Items", href: "/gifts/reports/items", description: "What sells best, what was lost and why", keywords: ["lost", "reason", "top"], permission: "profit:view" },
        { label: "Customer Pricing History", href: "/gifts/reports/pricing", description: "What each customer was quoted and sold", permission: "profit:view" },
      ],
    },
  ],
  routes: [
    { pattern: "/gifts/inquiries/new", label: "New Inquiry", parent: "/gifts/inquiries" },
    { pattern: "/gifts/inquiries/[id]", label: "Inquiry", parent: "/gifts/inquiries" },
    { pattern: "/gifts/quotations/[id]", label: "Quotation", parent: "/gifts/quotations" },
    { pattern: "/gifts/orders/new", label: "New Order without RFQ", parent: "/gifts/orders" },
    { pattern: "/gifts/orders/[id]", label: "Sales Order", parent: "/gifts/orders" },
    { pattern: "/gifts/deliveries/[id]", label: "Delivery Challan", parent: "/gifts/deliveries" },
    { pattern: "/gifts/invoices/[id]", label: "Invoice", parent: "/gifts/invoices" },
    { pattern: "/gifts/bills/[id]", label: "Bill", parent: "/gifts/bills" },
  ],
};

const purchaseWorkspace: Workspace = {
  id: "purchase",
  label: "Purchasing",
  icon: ShoppingCart,
  href: "/purchase",
  description: "Supplier purchase orders, goods receipts and supplier payments.",
  status: "active",
  permission: "purchase:view",
  cards: [
    {
      label: "Orders & Receipts",
      links: [
        { label: "Purchase Orders", href: "/purchase/orders", keywords: ["po"] },
        { label: "Goods Receipts", href: "/purchase/receipts", keywords: ["grn"] },
      ],
    },
    {
      label: "Supplier Accounts",
      links: [
        { label: "Supplier Payments", href: "/purchase/payments", permission: "finance:view" },
      ],
    },
  ],
  routes: [
    { pattern: "/purchase/orders/[id]", label: "Purchase Order", parent: "/purchase/orders" },
    { pattern: "/purchase/payments/[id]", label: "Supplier Payment", parent: "/purchase/payments" },
  ],
};

const inventoryWorkspace: Workspace = {
  id: "inventory",
  label: "Inventory",
  icon: Warehouse,
  href: "/inventory",
  description: "Stock by warehouse, reservations, movements, adjustments and transfers.",
  status: "active",
  permission: "inventory:view",
  cards: [
    {
      label: "Stock",
      links: [
        { label: "Stock Balance", href: "/inventory/stock", description: "On hand, reserved and available" },
        { label: "Stock Ledger", href: "/inventory/moves", description: "Every movement in and out" },
        { label: "Adjustments & Transfers", href: "/inventory/adjustments" },
        { label: "Warehouses", href: "/inventory/warehouses" },
      ],
    },
  ],
};

const mastersWorkspace: Workspace = {
  id: "masters",
  label: "CRM & Masters",
  icon: Users,
  href: "/masters",
  description: "One master record per customer, supplier and product.",
  status: "active",
  permission: "masters:view",
  cards: [
    {
      label: "Shared Records",
      links: [
        { label: "Customers", href: "/masters/customers", keywords: ["crm", "client"] },
        { label: "Suppliers", href: "/masters/suppliers", keywords: ["vendor"] },
        { label: "Gift Catalogue", href: "/masters/products", keywords: ["product", "item", "sku"] },
        { label: "Our Companies", href: "/masters/companies", description: "Whose name is on the PO, challan and invoice", keywords: ["ordered by", "letterhead", "logo", "pharma logics"] },
      ],
    },
  ],
  routes: [
    { pattern: "/masters/customers/[id]", label: "Customer", parent: "/masters/customers" },
    { pattern: "/masters/suppliers/[id]", label: "Supplier", parent: "/masters/suppliers" },
    { pattern: "/masters/products/[id]", label: "Product", parent: "/masters/products" },
  ],
};

const financeWorkspace: Workspace = {
  id: "finance",
  label: "Finance",
  icon: Landmark,
  href: "/finance",
  description: "Receipts, ledger, receivables, payables and financial statements.",
  status: "active",
  permission: "finance:view",
  cards: [
    {
      label: "Transactions",
      links: [
        { label: "Cash & Bank Accounts", href: "/finance/money", description: "Every plus and minus of each account, transfers and opening balances", keywords: ["balance", "bkash", "transfer", "account"] },
        { label: "All Transactions", href: "/finance/transactions", description: "What happened, in plain words, and which accounts went up or down", keywords: ["history", "money"] },
        { label: "Office Costs", href: "/finance/office-expenses", description: "Rent, salary and bills, and their effect on the goods", keywords: ["rent", "salary", "overhead", "expense"] },
        { label: "Customer Receipts", href: "/finance/receipts", keywords: ["payment", "collection", "advance"] },
        { label: "Refunds to Customers", href: "/finance/refunds", description: "Unused advances and credited amounts given back", keywords: ["return", "money back"] },
        { label: "Salaries", href: "/finance/payroll", description: "Employees, advances, the salary sheet of a month and its payment", keywords: ["payroll", "employee", "staff", "wages"], permission: "finance:create" },
        { label: "Journal Entries", href: "/finance/journals", keywords: ["voucher", "jv"] },
        { label: "Chart of Accounts", href: "/finance/accounts", keywords: ["coa", "ledger"] },
      ],
    },
    {
      label: "Month End",
      links: [
        { label: "Bank Statement Check", href: "/finance/reconciliation", description: "Tick what the bank shows and find the difference", keywords: ["reconciliation", "statement"] },
        { label: "Fixed Assets", href: "/finance/assets", description: "Furniture, computers, vehicles and their monthly depreciation", keywords: ["depreciation", "furniture", "computer"] },
        { label: "VAT & AIT Certificates", href: "/finance/tax-kept", description: "Tax customers kept back, and the certificates still to collect", keywords: ["vds", "tds", "mushak", "ait", "tax"] },
        { label: "Closing", href: "/finance/closing", description: "Lock finished months, so nothing in them changes", keywords: ["lock", "period", "year end"] },
      ],
    },
    {
      label: "Statements",
      links: [
        { label: "Profit & Loss", href: "/finance/reports/profit-loss", description: "By business and consolidated", keywords: ["pnl", "income statement"] },
        { label: "Balance Sheet", href: "/finance/reports/balance-sheet" },
        { label: "Cash Flow", href: "/finance/reports/cash-flow" },
        { label: "Trial Balance", href: "/finance/reports/trial-balance" },
        { label: "Order Report", href: "/finance/reports/order", description: "One order from the inquiry to its closing, with all its cash flow", keywords: ["po", "story", "history", "one order", "cash flow"] },
      ],
    },
    {
      label: "Receivables & Payables",
      links: [
        { label: "Receivable Aging", href: "/finance/reports/receivables", keywords: ["ar", "debtors"] },
        { label: "Payable Aging", href: "/finance/reports/payables", keywords: ["ap", "creditors"] },
        { label: "Account Ledger", href: "/finance/reports/ledger", keywords: ["gl", "general ledger"] },
      ],
    },
  ],
  routes: [
    { pattern: "/finance/journals/[id]", label: "Journal Entry", parent: "/finance/journals" },
    { pattern: "/finance/receipts/[id]", label: "Money Receipt", parent: "/finance/receipts" },
  ],
};

const adminWorkspace: Workspace = {
  id: "admin",
  label: "Administration",
  icon: Settings,
  href: "/admin",
  description: "Users and roles, approval thresholds, audit trail.",
  status: "active",
  permission: "admin:view",
  cards: [
    {
      label: "Users & Controls",
      links: [
        { label: "Employees & Users", href: "/admin/users", description: "New employee, role and sign-in", keywords: ["staff", "role", "password"] },
        { label: "Settings & Approval Stages", href: "/admin/settings", keywords: ["margin", "company"] },
        { label: "Audit Trail", href: "/admin/audit", keywords: ["log", "history"] },
      ],
    },
  ],
};

const planned = (id: string, label: string, icon: Workspace["icon"], description: string): Workspace => ({ id, label, icon, href: `/${id}`, description, status: "planned" });

/** Every module in sidebar order. */
export const workspaces: readonly Workspace[] = [
  giftsWorkspace,
  purchaseWorkspace,
  inventoryWorkspace,
  mastersWorkspace,
  financeWorkspace,
  adminWorkspace,
  planned("indenting", "Indenting", Boxes, "Module 02"),
  planned("transport", "Transport Commission", Truck, "Module 03"),
  planned("cnf", "C&F Commission", Building2, "Module 04"),
  planned("online", "Online Business", ShoppingBag, "Module 05"),
  planned("export", "Export", Ship, "Module 06"),
  planned("tender", "Government Tender", Gavel, "Module 07"),
];

/** Listed under "Setup" in the sidebar. */
export const SETUP_WORKSPACES: ReadonlySet<string> = new Set(["masters", "admin"]);

/**
 * The menus as a role may see them in a business: modules and links it holds the permission
 * for. A business that is not built yet has only its own "Soon" entry and the shared setup.
 */
export function workspacesFor(role: string | undefined, business: Business): Workspace[] {
  if (!role) return [];
  const { workspace: own, ready } = businessInfo(business);
  const inBusiness = (ws: Workspace) => SETUP_WORKSPACES.has(ws.id) || (ready ? ws.id === own || (ws.status === "active" && ws.id !== "gifts") : ws.id === own);
  const allowed = (link: NavLink, ws: Workspace) => can(role, link.permission ?? ws.permission ?? "authenticated");
  return workspaces
    .filter((ws) => inBusiness(ws) && (ws.status === "planned" || can(role, ws.permission ?? "authenticated")))
    .map((ws) => ({
      ...ws,
      shortcuts: ws.shortcuts?.filter((l) => allowed(l, ws)),
      cards: ws.cards?.map((c) => ({ ...c, links: c.links.filter((l) => allowed(l, ws)) })).filter((c) => c.links.length > 0),
    }));
}

export interface SearchEntry extends NavLink {
  group: string;
}

export function searchEntries(list: readonly Workspace[] = workspaces): SearchEntry[] {
  const entries = new Map<string, SearchEntry>();
  entries.set("/", { label: "Dashboard", href: "/", group: "Workspaces", description: "Management dashboard", keywords: ["home"] });
  entries.set("/approvals", { label: "Approvals", href: "/approvals", group: "Workspaces", description: "Quotations, purchase orders and payment changes waiting for approval", keywords: ["approve", "pending"] });
  entries.set("/notifications", { label: "Notifications", href: "/notifications", group: "Workspaces", description: "Everything that concerns you", keywords: ["alerts", "bell"] });
  entries.set("/profile", { label: "My profile", href: "/profile", group: "Workspaces", description: "Your name, contact details and password", keywords: ["account", "password", "phone", "email"] });
  for (const workspace of list) {
    if (workspace.status !== "active") continue;
    entries.set(workspace.href, { label: workspace.label, href: workspace.href, description: workspace.description, group: "Workspaces" });
    for (const link of workspaceLinks(workspace)) if (!entries.has(link.href)) entries.set(link.href, { ...link, group: workspace.label });
  }
  return [...entries.values()];
}

export function workspaceLinks(workspace: Workspace): NavLink[] {
  return [...(workspace.shortcuts ?? []), ...(workspace.cards ?? []).flatMap((card) => card.links)];
}

export function findWorkspace(pathname: string, list: readonly Workspace[] = workspaces): Workspace | undefined {
  return list.find((w) => w.status === "active" && (pathname === w.href || pathname.startsWith(`${w.href}/`)));
}

export function matchesPattern(pattern: string, pathname: string): boolean {
  const expected = pattern.split("/").filter(Boolean);
  const actual = pathname.split("/").filter(Boolean);
  return expected.length === actual.length && expected.every((segment, index) => /^\[.+\]$/.test(segment) || segment === actual[index]);
}

export function resolveBreadcrumbs(pathname: string, list: readonly Workspace[] = workspaces): Breadcrumb[] {
  const workspace = findWorkspace(pathname, list);
  if (!workspace) return [];
  const crumbs: Breadcrumb[] = [{ label: workspace.label, href: workspace.href }];
  if (pathname === workspace.href) return crumbs;
  const links = workspaceLinks(workspace);
  const link = links.find((item) => item.href === pathname);
  if (link) return [...crumbs, { label: link.label, href: link.href }];
  // Static patterns ("/new") before dynamic ones ("/[id]").
  const routes = [...(workspace.routes ?? [])].sort((a, b) => Number(a.pattern.includes("[")) - Number(b.pattern.includes("[")));
  const route: NavRoute | undefined = routes.find((item) => matchesPattern(item.pattern, pathname));
  if (!route) return crumbs;
  const parent = route.parent ? links.find((item) => item.href === route.parent) : undefined;
  return [...crumbs, ...(parent ? [{ label: parent.label, href: parent.href }] : []), { label: route.label, href: pathname }];
}

/** Is this the page of the link, or one below it? Module landing pages match only themselves. */
export const isWithin = (pathname: string | null, href: string) => pathname === href || !!pathname?.startsWith(`${href}/`);
export const isPageActive = (pathname: string | null, href: string, exact = false) =>
  exact || workspaces.some((workspace) => workspace.href === href) ? pathname === href : isWithin(pathname, href);
