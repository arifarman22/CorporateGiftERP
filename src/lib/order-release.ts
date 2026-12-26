import { badRequest } from "@/lib/api/errors";

/** Buying, stock, delivery, costs and billing of a sales order start once a manager released it. */
export function assertReleased(order: { releasedAt: Date | null }) {
  if (!order.releasedAt) throw badRequest("This order is not released yet. A manager has to release it first.");
}
