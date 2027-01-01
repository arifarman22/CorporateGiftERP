"use client";

import { date, ListPage, money, Num, pct, PoCell, Status } from "@/components/erp/kit";
import { type OrderPos, poNumbers } from "@/lib/po-numbers";

interface Row {
  id: string;
  no: string;
  revision: number;
  date: string;
  validUntil: string | null;
  status: string;
  customer: { name: string };
  company: { name: string };
  inquiry: { no: string };
  /** The sales order of the accepted revision. */
  order: OrderPos | null;
  total: number;
  profit: number;
  marginPct: number;
}

export default function QuotationsPage() {
  return (
    <ListPage<Row>
      title="Quotations"
      subtitle="Every revision is kept. Only the accepted revision becomes a sales order."
      endpoint="/api/gifts/quotations"
      rowHref={(r) => `/gifts/quotations/${r.id}`}
      rowLabel={(r) => `${r.no} rev ${r.revision}`}
      searchText={(r) => `${r.no} ${r.customer.name} ${r.company.name} ${r.inquiry.no} ${r.status}`}
      searchPlaceholder="Search quotation, customer or PO…"
      poOf={(r) => poNumbers(r.order)}
      columns={[
        { id: "no", header: "Quotation", cell: (r) => <span className="font-mono text-xs font-semibold">{r.no} <span className="text-ink-faint">rev {r.revision}</span></span>, sortValue: (r) => `${r.no}-${r.revision}` },
        { id: "date", header: "Date", cell: (r) => date(r.date), sortValue: (r) => r.date, hideBelow: "sm" },
        { id: "customer", header: "Customer", cell: (r) => r.customer.name, sortValue: (r) => r.customer.name },
        { id: "po", header: "PO number", cell: (r) => <PoCell pos={poNumbers(r.order)} />, sortValue: (r) => poNumbers(r.order)[0] ?? "", hideBelow: "md" },
        { id: "company", header: "Ordered By", cell: (r) => r.company.name, sortValue: (r) => r.company.name, hideBelow: "lg" },
        { id: "valid", header: "Valid until", cell: (r) => (r.validUntil ? date(r.validUntil) : "—"), sortValue: (r) => r.validUntil ?? "", hideBelow: "md" },
        { id: "total", header: "Total", cell: (r) => <Num>{money(r.total)}</Num>, sortValue: (r) => r.total, className: "text-right" },
        { id: "margin", header: "Margin", cell: (r) => <Num tone={r.marginPct < 0 ? "bad" : undefined}>{pct(r.marginPct)}</Num>, sortValue: (r) => r.marginPct, className: "text-right", hideBelow: "md" },
        { id: "status", header: "Status", cell: (r) => <Status status={r.status} />, sortValue: (r) => r.status },
      ]}
    />
  );
}
