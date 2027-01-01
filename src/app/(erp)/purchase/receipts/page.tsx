"use client";

import Link from "next/link";
import { date, ListPage, money, Num, qty } from "@/components/erp/kit";
import { type OrderPos, poNumbers } from "@/lib/po-numbers";

interface Row {
  id: string;
  no: string;
  date: string;
  supplierRef: string | null;
  po: { id: string; no: string; giftOrder: OrderPos | null; supplier: { name: string } };
  warehouse: { name: string };
  items: { qty: number; rejectedQty: number; damagedQty: number; unitCost: number }[];
}

const sumOf = (r: Row, k: "qty" | "rejectedQty" | "damagedQty") => r.items.reduce((t, i) => t + i[k], 0);

export default function GoodsReceiptsPage() {
  return (
    <ListPage<Row>
      title="Goods receipts"
      subtitle="What arrived from suppliers: accepted into stock, rejected and damaged. Receive goods from the purchase order."
      endpoint="/api/purchase/receipts"
      rowHref={(r) => `/purchase/orders/${r.po.id}`}
      rowLabel={(r) => r.no}
      searchText={(r) => `${r.no} ${r.po.no} ${r.po.supplier.name} ${r.supplierRef ?? ""}`}
      poOf={(r) => [r.po.no, ...poNumbers(r.po.giftOrder)]}
      columns={[
        { id: "no", header: "GRN", cell: (r) => <span className="font-mono text-xs font-semibold">{r.no}</span>, sortValue: (r) => r.no },
        { id: "date", header: "Date", cell: (r) => date(r.date), sortValue: (r) => r.date },
        { id: "supplier", header: "Supplier", cell: (r) => r.po.supplier.name, sortValue: (r) => r.po.supplier.name },
        { id: "po", header: "PO", cell: (r) => <Link href={`/purchase/orders/${r.po.id}`} className="font-mono text-xs text-accent-strong hover:underline">{r.po.no}</Link>, sortValue: (r) => r.po.no, hideBelow: "md" },
        { id: "customerPo", header: "Customer PO", cell: (r) => r.po.giftOrder?.customerPoNo ?? "—", sortValue: (r) => r.po.giftOrder?.customerPoNo ?? "", hideBelow: "lg" },
        { id: "wh", header: "Warehouse", cell: (r) => r.warehouse.name, hideBelow: "lg" },
        { id: "accepted", header: "Accepted", cell: (r) => <Num>{qty(sumOf(r, "qty"))}</Num>, className: "text-right" },
        { id: "rejected", header: "Rejected / damaged", cell: (r) => <Num tone={sumOf(r, "rejectedQty") + sumOf(r, "damagedQty") > 0 ? "bad" : "muted"}>{qty(sumOf(r, "rejectedQty"))} / {qty(sumOf(r, "damagedQty"))}</Num>, className: "text-right", hideBelow: "md" },
        { id: "value", header: "Value", cell: (r) => <Num>{money(r.items.reduce((t, i) => t + i.qty * i.unitCost, 0))}</Num>, className: "text-right", hideBelow: "sm" },
      ]}
    />
  );
}
