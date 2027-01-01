"use client";

import { date, ListPage, Num, PoCell, qty } from "@/components/erp/kit";
import { type OrderPos, poNumbers } from "@/lib/po-numbers";

interface Row {
  id: string;
  no: string;
  date: string;
  receivedBy: string | null;
  vehicleNo: string | null;
  order: OrderPos & { customer: { name: string } };
  warehouse: { name: string };
  items: { qty: number }[];
}

export default function DeliveriesPage() {
  return (
    <ListPage<Row>
      title="Deliveries"
      subtitle="Delivery challans. Create one from the sales order."
      endpoint="/api/gifts/deliveries"
      rowHref={(r) => `/gifts/deliveries/${r.id}`}
      rowLabel={(r) => r.no}
      searchText={(r) => `${r.no} ${r.order.no} ${r.order.customer.name} ${r.receivedBy ?? ""}`}
      poOf={(r) => poNumbers(r.order)}
      columns={[
        { id: "no", header: "Challan", cell: (r) => <span className="font-mono text-xs font-semibold">{r.no}</span>, sortValue: (r) => r.no },
        { id: "date", header: "Date", cell: (r) => date(r.date), sortValue: (r) => r.date },
        { id: "customer", header: "Customer", cell: (r) => r.order.customer.name, sortValue: (r) => r.order.customer.name },
        { id: "order", header: "Order", cell: (r) => <span className="font-mono text-xs">{r.order.no}</span>, sortValue: (r) => r.order.no, hideBelow: "md" },
        { id: "po", header: "PO number", cell: (r) => <PoCell pos={poNumbers(r.order)} />, sortValue: (r) => poNumbers(r.order)[0] ?? "", hideBelow: "md" },
        { id: "from", header: "From", cell: (r) => r.warehouse.name, hideBelow: "lg" },
        { id: "qty", header: "Quantity", cell: (r) => <Num>{qty(r.items.reduce((t, i) => t + i.qty, 0))}</Num>, className: "text-right" },
        { id: "by", header: "Received by", cell: (r) => r.receivedBy ?? "—", hideBelow: "md" },
      ]}
    />
  );
}
