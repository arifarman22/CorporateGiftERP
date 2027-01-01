/** Our live purchase orders of a sales order, for lists that are searched by PO. */
export const PO_NOS = { where: { status: { not: "CANCELLED" as const } }, orderBy: { no: "asc" as const }, select: { no: true } };
/** A sales order with the customer's PO number. */
export const ORDER_PO = { select: { id: true, no: true, customerPoNo: true } } as const;
/** The same with our own purchase orders for it. */
export const ORDER_POS = { select: { id: true, no: true, customerPoNo: true, purchaseOrders: PO_NOS } };

export interface OrderPos {
  id: string;
  no: string;
  customerPoNo: string | null;
  purchaseOrders?: { no: string }[];
}

/** Every PO number of an order: the customer's own first, then ours to the suppliers. */
export const poNumbers = (order: Omit<OrderPos, "id" | "no"> | null | undefined): string[] => (order ? [...(order.customerPoNo ? [order.customerPoNo] : []), ...(order.purchaseOrders ?? []).map((p) => p.no)] : []);
