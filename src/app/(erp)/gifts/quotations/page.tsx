"use client";

import { date, ListPage, money, Num, pct, Status } from "@/components/erp/kit";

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
      columns={[
        { id: "no", header: "Quotation", cell: (r) => <span className="font-mono text-xs font-semibold">{r.no} <span className="text-ink-faint">rev {r.revision}</span></span>, sortValue: (r) => `${r.no}-${r.revision}` },
        { id: "date", header: "Date", cell: (r) => date(r.date), sortValue: (r) => r.date, hideBelow: "sm" },
        { id: "customer", header: "Customer", cell: (r) => r.customer.name, sortValue: (r) => r.customer.name },
        { id: "company", header: "Ordered By", cell: (r) => r.company.name, sortValue: (r) => r.company.name, hideBelow: "lg" },
        { id: "valid", header: "Valid until", cell: (r) => (r.validUntil ? date(r.validUntil) : "—"), sortValue: (r) => r.validUntil ?? "", hideBelow: "md" },
        { id: "total", header: "Total", cell: (r) => <Num>{money(r.total)}</Num>, sortValue: (r) => r.total, className: "text-right" },
        { id: "margin", header: "Margin", cell: (r) => <Num tone={r.marginPct < 0 ? "bad" : undefined}>{pct(r.marginPct)}</Num>, sortValue: (r) => r.marginPct, className: "text-right", hideBelow: "md" },
        { id: "status", header: "Status", cell: (r) => <Status status={r.status} />, sortValue: (r) => r.status },
      ]}
    />
  );
}
