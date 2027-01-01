"use client";

import Link from "next/link";
import { date, ListPage, money, Num, PoCell, qty, Status } from "@/components/erp/kit";
import { type OrderPos, poNumbers } from "@/lib/po-numbers";

interface Row {
  id: string;
  no: string;
  description: string;
  qty: number;
  cost: number;
  status: string;
  requestedAt: string;
  customerFeedback: string | null;
  supplier: { name: string } | null;
  inquiry: { id: string; no: string; orders: OrderPos[]; customer?: { name: string } };
}

export default function SamplesPage() {
  return (
    <ListPage<Row>
      title="Samples"
      subtitle="Every sample with its cost and the customer's feedback. Request and update samples on the inquiry."
      endpoint="/api/gifts/samples"
      rowHref={(r) => `/gifts/inquiries/${r.inquiry.id}`}
      rowLabel={(r) => r.no}
      searchText={(r) => `${r.no} ${r.description} ${r.inquiry.no} ${r.inquiry.customer?.name ?? ""} ${r.supplier?.name ?? ""} ${r.status}`}
      poOf={(r) => r.inquiry.orders.flatMap(poNumbers)}
      columns={[
        { id: "no", header: "Sample", cell: (r) => <span className="font-mono text-xs font-semibold">{r.no}</span>, sortValue: (r) => r.no },
        { id: "desc", header: "Description", cell: (r) => <span className="flex flex-col"><span>{r.description}</span><span className="text-xs text-ink-faint">{r.inquiry.customer?.name}</span></span>, sortValue: (r) => r.description },
        { id: "inquiry", header: "Inquiry", cell: (r) => <Link href={`/gifts/inquiries/${r.inquiry.id}`} className="font-mono text-xs text-accent-strong hover:underline">{r.inquiry.no}</Link>, hideBelow: "md" },
        { id: "po", header: "PO number", cell: (r) => <PoCell pos={r.inquiry.orders.flatMap(poNumbers)} />, sortValue: (r) => r.inquiry.orders.flatMap(poNumbers)[0] ?? "", hideBelow: "md" },
        { id: "supplier", header: "Supplier", cell: (r) => r.supplier?.name ?? "—", hideBelow: "lg" },
        { id: "requested", header: "Requested", cell: (r) => date(r.requestedAt), sortValue: (r) => r.requestedAt, hideBelow: "md" },
        { id: "qty", header: "Qty", cell: (r) => <Num>{qty(r.qty)}</Num>, className: "text-right", hideBelow: "lg" },
        { id: "cost", header: "Cost", cell: (r) => <Num>{money(r.cost)}</Num>, sortValue: (r) => r.cost, className: "text-right" },
        { id: "status", header: "Status", cell: (r) => <Status status={r.status} />, sortValue: (r) => r.status },
        { id: "feedback", header: "Feedback", cell: (r) => <span className="line-clamp-2 text-ink-muted">{r.customerFeedback ?? ""}</span>, hideBelow: "lg" },
      ]}
      footer={(rows) => ({ cost: <Num>{money(rows.reduce((t, r) => t + r.cost, 0))}</Num> })}
    />
  );
}
