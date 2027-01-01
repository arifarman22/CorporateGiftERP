"use client";

import { useState } from "react";
import { CompanyFilter, type CompanyName } from "@/components/erp/company-field";
import { date, ListPage, money, Num, PoCell, Status } from "@/components/erp/kit";
import { type OrderPos, poNumbers } from "@/lib/po-numbers";

interface Row {
  id: string;
  no: string;
  date: string;
  dueDate: string | null;
  status: string;
  total: number;
  paid: number;
  credited: number;
  outstanding: number;
  customer: { name: string };
  company: CompanyName;
  order: OrderPos;
  billSubmittedAt: string | null;
}

const daysLate = (r: Row, today: string) => (r.outstanding > 0 && r.dueDate ? Math.max(0, Math.round((Date.parse(today) - Date.parse(r.dueDate.slice(0, 10))) / 86_400_000)) : 0);

export default function InvoicesPage() {
  const today = new Date().toISOString().slice(0, 10);
  const [companyId, setCompanyId] = useState("");
  return (
    <ListPage<Row>
      title="Invoices"
      subtitle="Customer invoices. Create one from the sales order; record payments under Finance › Receipts."
      endpoint="/api/finance/invoices"
      rowFilter={(r) => !companyId || r.company.id === companyId}
      above={(rows) => <CompanyFilter rows={rows} value={companyId} onChange={setCompanyId} />}
      rowHref={(r) => `/gifts/invoices/${r.id}`}
      rowLabel={(r) => r.no}
      searchText={(r) => `${r.no} ${r.customer.name} ${r.company.name} ${r.order.no} ${r.status}`}
      poOf={(r) => poNumbers(r.order)}
      columns={[
        { id: "no", header: "Invoice", cell: (r) => <span className="font-mono text-xs font-semibold">{r.no}</span>, sortValue: (r) => r.no },
        { id: "date", header: "Date", cell: (r) => date(r.date), sortValue: (r) => r.date, hideBelow: "sm" },
        { id: "customer", header: "Customer", cell: (r) => r.customer.name, sortValue: (r) => r.customer.name },
        { id: "po", header: "PO number", cell: (r) => <PoCell pos={poNumbers(r.order)} />, sortValue: (r) => poNumbers(r.order)[0] ?? "", hideBelow: "md" },
        { id: "company", header: "Ordered By", cell: (r) => r.company.name, sortValue: (r) => r.company.name, hideBelow: "lg" },
        { id: "due", header: "Due", cell: (r) => (r.dueDate ? <span className={r.outstanding > 0 && r.dueDate.slice(0, 10) < today ? "font-medium text-danger" : ""}>{date(r.dueDate)}</span> : "—"), sortValue: (r) => r.dueDate ?? "", hideBelow: "md" },
        { id: "bill", header: "Bill submitted", cell: (r) => (r.billSubmittedAt ? date(r.billSubmittedAt) : r.outstanding > 0 ? <span className="text-warning">Not yet</span> : "—"), sortValue: (r) => r.billSubmittedAt ?? "", hideBelow: "lg" },
        { id: "late", header: "Days late", cell: (r) => <Num tone={daysLate(r, today) ? "bad" : "muted"}>{daysLate(r, today) || "—"}</Num>, sortValue: (r) => daysLate(r, today), className: "text-right", hideBelow: "md" },
        { id: "total", header: "Total", cell: (r) => <Num>{money(r.total)}</Num>, sortValue: (r) => r.total, className: "text-right" },
        { id: "paid", header: "Received", cell: (r) => <Num>{money(r.paid)}</Num>, sortValue: (r) => r.paid, className: "text-right", hideBelow: "lg" },
        { id: "open", header: "Open", cell: (r) => <Num>{money(r.outstanding)}</Num>, sortValue: (r) => r.outstanding, className: "text-right" },
        { id: "status", header: "Status", cell: (r) => <Status status={r.status} />, sortValue: (r) => r.status },
      ]}
      footer={(rows) => ({ total: <Num>{money(rows.reduce((t, r) => t + (r.status === "CANCELLED" ? 0 : r.total), 0))}</Num>, open: <Num>{money(rows.reduce((t, r) => t + r.outstanding, 0))}</Num> })}
    />
  );
}
