"use client";

import { Bar, date, ListPage, money, Num, Profit, Status } from "@/components/erp/kit";
import { useSession } from "@/lib/auth/session";

interface Row {
  id: string;
  no: string;
  date: string;
  status: string;
  customer: { name: string };
  customerPoNo: string | null;
  deliveryDate: string | null;
  total: number;
  purchasedPct: number;
  receivedPct: number;
  deliveredPct: number;
  invoicedPct: number;
  outstanding: number;
  profit?: { estProfit: number; grossProfit: number; contribution: number };
}

export default function OrdersPage() {
  const { can } = useSession();
  const profit = can("profit:view");
  return (
    <ListPage<Row>
      title="Sales orders"
      subtitle="Confirmed customer orders: procurement, delivery, billing and profit per order."
      endpoint="/api/gifts/orders"
      rowHref={(r) => `/gifts/orders/${r.id}`}
      rowLabel={(r) => r.no}
      searchText={(r) => `${r.no} ${r.customer.name} ${r.customerPoNo ?? ""} ${r.status}`}
      columns={[
        { id: "no", header: "Order", cell: (r) => <span className="font-mono text-xs font-semibold">{r.no}</span>, sortValue: (r) => r.no },
        { id: "customer", header: "Customer", cell: (r) => <span className="flex flex-col"><span>{r.customer.name}</span>{r.customerPoNo && <span className="text-xs text-ink-faint">PO {r.customerPoNo}</span>}</span>, sortValue: (r) => r.customer.name },
        { id: "delivery", header: "Delivery by", cell: (r) => (r.deliveryDate ? date(r.deliveryDate) : "—"), sortValue: (r) => r.deliveryDate ?? "", hideBelow: "md" },
        { id: "total", header: "Value", cell: (r) => <Num>{money(r.total)}</Num>, sortValue: (r) => r.total, className: "text-right" },
        { id: "delivered", header: "Delivered", cell: (r) => <Bar value={r.deliveredPct} label={`Purchased ${r.purchasedPct}%, received ${r.receivedPct}%, delivered ${r.deliveredPct}%`} />, sortValue: (r) => r.deliveredPct, hideBelow: "md" },
        { id: "invoiced", header: "Invoiced", cell: (r) => <Bar value={r.invoicedPct} />, sortValue: (r) => r.invoicedPct, hideBelow: "lg" },
        { id: "due", header: "Receivable", cell: (r) => <Num tone={r.outstanding > 0 ? undefined : "muted"}>{money(r.outstanding)}</Num>, sortValue: (r) => r.outstanding, className: "text-right", hideBelow: "lg" },
        ...(profit ? [{ id: "gp", header: "Gross profit", cell: (r: Row) => <Profit value={r.profit?.grossProfit ?? 0} />, sortValue: (r: Row) => r.profit?.grossProfit ?? 0, className: "text-right", hideBelow: "lg" as const }] : []),
        { id: "status", header: "Status", cell: (r) => <Status status={r.status} />, sortValue: (r) => r.status },
      ]}
      footer={(rows) => ({ total: <Num>{money(rows.reduce((t, r) => t + r.total, 0))}</Num>, due: <Num>{money(rows.reduce((t, r) => t + r.outstanding, 0))}</Num> })}
    />
  );
}
