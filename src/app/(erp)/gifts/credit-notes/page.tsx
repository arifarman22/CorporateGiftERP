"use client";

import Link from "next/link";
import { date, ListPage, money, Num, PoCell } from "@/components/erp/kit";
import { type OrderPos, poNumbers } from "@/lib/po-numbers";

interface Row {
  id: string;
  no: string;
  date: string;
  reason: string;
  total: number;
  customer: { name: string };
  invoice: { id: string; no: string };
  order: OrderPos;
}

export default function CreditNotesPage() {
  return (
    <ListPage<Row>
      title="Credit notes"
      subtitle="Authorised credits against invoices (price adjustments and returns). Raise one from the invoice."
      endpoint="/api/finance/credit-notes"
      rowLabel={(r) => r.no}
      searchText={(r) => `${r.no} ${r.customer.name} ${r.invoice.no} ${r.reason}`}
      poOf={(r) => poNumbers(r.order)}
      columns={[
        { id: "no", header: "Credit note", cell: (r) => <span className="font-mono text-xs font-semibold">{r.no}</span>, sortValue: (r) => r.no },
        { id: "date", header: "Date", cell: (r) => date(r.date), sortValue: (r) => r.date },
        { id: "customer", header: "Customer", cell: (r) => r.customer.name, sortValue: (r) => r.customer.name },
        { id: "invoice", header: "Invoice", cell: (r) => <Link href={`/gifts/invoices/${r.invoice.id}`} className="font-mono text-xs text-accent-strong hover:underline">{r.invoice.no}</Link>, sortValue: (r) => r.invoice.no },
        { id: "po", header: "PO number", cell: (r) => <PoCell pos={poNumbers(r.order)} />, sortValue: (r) => poNumbers(r.order)[0] ?? "", hideBelow: "md" },
        { id: "reason", header: "Reason", cell: (r) => <span className="text-ink-muted">{r.reason}</span>, hideBelow: "md" },
        { id: "total", header: "Amount", cell: (r) => <Num>{money(r.total)}</Num>, sortValue: (r) => r.total, className: "text-right" },
      ]}
    />
  );
}
