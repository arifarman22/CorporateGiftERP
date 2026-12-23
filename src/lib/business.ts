import type { Business } from "@/generated/prisma/client";

/**
 * The businesses of the group, in the order of the navbar's business menu. The one picked
 * there is kept in a cookie: the menus follow it, and the server narrows every list and
 * statement of business-tagged records to it. Customers, suppliers, products and stock are
 * shared by all businesses (one master record each), so those are never narrowed.
 */
export const BUSINESSES: readonly { id: Business; label: string; workspace: string; module: string; ready: boolean }[] = [
  { id: "CORPORATE_GIFTS", label: "Corporate Gifts", workspace: "gifts", module: "Module 01", ready: true },
  { id: "INDENTING", label: "Indenting", workspace: "indenting", module: "Module 02", ready: false },
  { id: "TRANSPORT", label: "Transport Commission", workspace: "transport", module: "Module 03", ready: false },
  { id: "CNF", label: "C&F Commission", workspace: "cnf", module: "Module 04", ready: false },
  { id: "ONLINE", label: "Online Business", workspace: "online", module: "Module 05", ready: false },
  { id: "EXPORT", label: "Export", workspace: "export", module: "Module 06", ready: false },
  { id: "TENDER", label: "Government Tender", workspace: "tender", module: "Module 07", ready: false },
];

export const DEFAULT_BUSINESS: Business = "CORPORATE_GIFTS";
/** Cookies are shared by every app on the same host name, so the name is this app's own. */
export const BUSINESS_COOKIE = "pl_business";

export const businessInfo = (id: Business) => BUSINESSES.find((b) => b.id === id) ?? BUSINESSES[0];

export function isBusiness(value: string | null | undefined): value is Business {
  return BUSINESSES.some((b) => b.id === value);
}

/** The business in a Cookie header or `document.cookie`; missing or unknown values mean the default. */
export function businessFromCookies(cookies: string | null | undefined): Business {
  for (const part of (cookies ?? "").split(";")) {
    const [name, value] = part.trim().split("=");
    if (name === BUSINESS_COOKIE && isBusiness(value)) return value;
  }
  return DEFAULT_BUSINESS;
}

/** The business an API request is for. */
export const businessOf = (request: Request): Business => businessFromCookies(request.headers.get("cookie"));
