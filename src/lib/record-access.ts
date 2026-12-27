import { can, type Permission } from "@/lib/permissions";

/**
 * Who may see and add to the notes and files of a record: the same right as the record itself.
 * Anyone who sees the record may add a note; files need a right to change it (any one of
 * `files`). Shared by the API and the screens.
 */
const ACCESS = {
  GIFT_INQUIRY: { view: "gifts:view", files: ["gifts:edit"], remove: "gifts:delete" },
  GIFT_QUOTATION: { view: "gifts:view", files: ["gifts:edit"], remove: "gifts:delete" },
  GIFT_SAMPLE: { view: "gifts:view", files: ["gifts:edit"], remove: "gifts:delete" },
  GIFT_ORDER: { view: "gifts:view", files: ["gifts:edit"], remove: "gifts:delete" },
  // Inventory officers attach the signed challan.
  GIFT_DELIVERY: { view: "gifts:view", files: ["gifts:edit", "inventory:edit"], remove: "gifts:delete" },
  GIFT_INVOICE: { view: "finance:view", files: ["finance:edit"], remove: "finance:delete" },
  // Signed vouchers, cheque copies and bills.
  SUPPLIER_PAYMENT: { view: "finance:view", files: ["finance:create", "finance:edit"], remove: "finance:delete" },
  CUSTOMER_RECEIPT: { view: "finance:view", files: ["finance:create", "finance:edit"], remove: "finance:delete" },
  OFFICE_EXPENSE: { view: "finance:view", files: ["finance:create", "finance:edit"], remove: "finance:delete" },
  PURCHASE_ORDER: { view: "purchase:view", files: ["purchase:edit"], remove: "purchase:delete" },
  GOODS_RECEIPT: { view: "purchase:view", files: ["purchase:edit"], remove: "purchase:delete" },
  CUSTOMER: { view: "masters:view", files: ["masters:create", "masters:edit"], remove: "masters:delete" },
  SUPPLIER: { view: "masters:view", files: ["masters:create", "masters:edit"], remove: "masters:delete" },
  // The logo is on every printed document.
  COMPANY: { view: "authenticated", files: ["masters:create", "masters:edit"], remove: "masters:delete" },
  PRODUCT: { view: "masters:view", files: ["masters:create", "masters:edit"], remove: "masters:delete" },
} as const satisfies Record<string, { view: Permission; files: readonly Permission[]; remove: Permission }>;

export type EntityType = keyof typeof ACCESS;
export const ENTITY_TYPES = Object.keys(ACCESS) as [EntityType, ...EntityType[]];
export type RecordAction = "view" | "files" | "remove";

export function canAccessRecord(role: string, entityType: string, action: RecordAction): boolean {
  if (!Object.hasOwn(ACCESS, entityType)) return false;
  const rule = ACCESS[entityType as EntityType];
  if (!can(role, rule.view)) return false;
  if (action === "view") return true;
  return action === "remove" ? can(role, rule.remove) : rule.files.some((p) => can(role, p));
}
