import { twoFactorRoles } from "@/lib/auth/two-factor-roles";
import { db } from "@/lib/prisma/client";

export interface FieldChange {
  field: string;
  before: unknown;
  after: unknown;
}

const USER_FIELDS = { id: true, name: true, phone: true, email: true, role: true, isActive: true, totpEnabledAt: true } as const;
const byId = (id: string) => ({ where: { id } });

/** Records whose old and new values are kept, by API path. New documents need no "before": the request holds them. */
const LOADERS: [RegExp, (id: string) => Promise<unknown>][] = [
  [/^\/api\/admin\/settings$/, async () => ({ ...Object.fromEntries((await db().setting.findMany()).map((s) => [s.key, s.value])), company: await db().company.findFirst({ where: { isDefault: true } }) })],
  [/^\/api\/admin\/security$/, async () => ({ twoFactorRoles: await twoFactorRoles() })],
  [/^\/api\/gifts\/targets$/, async () => (await db().setting.findUnique({ where: { key: "giftTargets" } }))?.value],
  // No id in the path: the record is the signed-in user.
  [/^\/api\/account\/profile$/, (id) => db().user.findUnique({ ...byId(id), select: USER_FIELDS })],
  [/^\/api\/admin\/users\/([^/]+)/, (id) => db().user.findUnique({ ...byId(id), select: USER_FIELDS })],
  [/^\/api\/masters\/customers\/([^/]+)/, (id) => db().customer.findUnique({ ...byId(id), include: { contacts: true } })],
  [/^\/api\/masters\/suppliers\/([^/]+)/, (id) => db().supplier.findUnique(byId(id))],
  [/^\/api\/masters\/companies\/([^/]+)/, (id) => db().company.findUnique(byId(id))],
  [/^\/api\/masters\/products\/([^/]+)/, (id) => db().product.findUnique(byId(id))],
  [/^\/api\/masters\/warehouses\/([^/]+)/, (id) => db().warehouse.findUnique(byId(id))],
  [/^\/api\/finance\/accounts\/([^/]+)/, (id) => db().account.findUnique(byId(id))],
  [/^\/api\/finance\/invoices\/([^/]+)/, (id) => db().giftInvoice.findUnique(byId(id))],
  [/^\/api\/finance\/office-expenses\/([^/]+)/, (id) => db().officeExpense.findUnique(byId(id))],
  [/^\/api\/finance\/closing$/, async () => (await db().setting.findUnique({ where: { key: "books" } }))?.value],
  [/^\/api\/finance\/money\/([0-9a-f-]{36})$/, (id) => db().account.findUnique(byId(id))],
  [/^\/api\/finance\/refunds\/([^/]+)/, (id) => db().customerRefund.findUnique(byId(id))],
  [/^\/api\/finance\/order-expenses\/([^/]+)/, (id) => db().giftOrderExpense.findUnique(byId(id))],
  [/^\/api\/finance\/assets\/([0-9a-f-]{36})/, (id) => db().fixedAsset.findUnique(byId(id))],
  [/^\/api\/finance\/payroll\/employees\/([^/]+)/, (id) => db().employee.findUnique(byId(id))],
  [/^\/api\/finance\/payroll\/sheets\/([^/]+)/, (id) => db().payrollRun.findUnique({ ...byId(id), include: { items: true } })],
  [/^\/api\/finance\/payroll\/payments\/([^/]+)/, (id) => db().salaryPayment.findUnique(byId(id))],
  [/^\/api\/finance\/payroll\/advances\/([^/]+)/, (id) => db().salaryAdvance.findUnique(byId(id))],
  [/^\/api\/finance\/tax-kept\/([^/]+)/, (id) => db().customerReceipt.findUnique({ ...byId(id), select: { id: true, vatCertNo: true, aitCertNo: true } })],
  [/^\/api\/finance\/reconciliation\/([^/]+)/, (id) => db().bankReconciliation.findUnique(byId(id))],
  [/^\/api\/finance\/payment-changes\/payment\/([^/]+)/, (id) => db().supplierPayment.findUnique(byId(id))],
  [/^\/api\/finance\/payment-changes\/receipt\/([^/]+)/, (id) => db().customerReceipt.findUnique({ ...byId(id), include: { allocations: true } })],
  [/^\/api\/gifts\/inquiries\/([^/]+)/, (id) => db().giftInquiry.findUnique({ ...byId(id), include: { items: true } })],
  [/^\/api\/gifts\/inquiry-items\/([^/]+)/, (id) => db().giftInquiryItem.findUnique({ ...byId(id), include: { offers: true } })],
  [/^\/api\/gifts\/offers\/([^/]+)/, (id) => db().giftSupplierOffer.findUnique(byId(id))],
  [/^\/api\/gifts\/quotations\/([^/]+)/, (id) => db().giftQuotation.findUnique({ ...byId(id), include: { items: true } })],
  [/^\/api\/gifts\/samples\/([^/]+)/, (id) => db().giftSample.findUnique(byId(id))],
  [/^\/api\/gifts\/orders\/([^/]+)/, (id) => db().giftOrder.findUnique(byId(id))],
  [/^\/api\/purchase\/orders\/([^/]+)/, (id) => db().purchaseOrder.findUnique(byId(id))],
  [/^\/api\/common\/activities\/([^/]+)/, (id) => db().activity.findUnique(byId(id))],
  [/^\/api\/common\/attachments\/([^/]+)/, (id) => db().attachment.findUnique({ ...byId(id), select: { id: true, entityType: true, entityId: true, fileName: true, size: true, uploadedBy: true } })],
];

/** The record a request is about to change, as plain JSON. Undefined when the path has none. */
export async function auditSnapshot(request: Request, actorId?: string): Promise<unknown> {
  if (request.method === "GET" || request.method === "HEAD") return undefined;
  const path = new URL(request.url).pathname;
  for (const [pattern, load] of LOADERS) {
    const match = pattern.exec(path);
    if (!match) continue;
    try {
      return JSON.parse(JSON.stringify((await load(match[1] ?? actorId ?? "")) ?? null));
    } catch (error) {
      console.error("[audit] could not read the record", error);
      return undefined;
    }
  }
  return undefined;
}

/** Leaf values by path. Rows of a list are keyed by their id, so a removed line shows as removed. */
function flatten(value: unknown, path: string, out: Map<string, unknown>) {
  if (value !== null && typeof value === "object") {
    const entries = Array.isArray(value) ? value.map((v, i) => [(v as { id?: string } | null)?.id ?? String(i), v] as const) : Object.entries(value);
    for (const [key, v] of entries) if (key !== "updatedAt") flatten(v, path ? `${path}.${key}` : key, out);
  } else {
    out.set(path, value);
  }
}

export function diffRecords(before: unknown, after: unknown): FieldChange[] {
  const a = new Map<string, unknown>();
  const b = new Map<string, unknown>();
  if (before !== null) flatten(before, "", a);
  if (after !== null) flatten(after, "", b);
  return [...new Set([...a.keys(), ...b.keys()])]
    .map((field) => ({ field, before: a.get(field) ?? null, after: b.get(field) ?? null }))
    .filter((c) => c.before !== c.after);
}
