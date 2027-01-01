"use client";

import { useState } from "react";
import { date, humanize, ListPage, money, NewButton, Num, PoCell, Status } from "@/components/erp/kit";
import { SelectField } from "@/components/ui/form-field";
import { type OrderPos, poNumbers } from "@/lib/po-numbers";

interface Row {
  id: string;
  no: string;
  date: string;
  status: string;
  ownerName: string | null;
  dueDate: string | null;
  followUpDate: string | null;
  occasion: string | null;
  customer: { name: string };
  company: { name: string };
  orders: OrderPos[];
  itemCount: number;
  estCost: number;
  missingSpecs: number;
  _count: { quotations: number; samples: number };
}

const STATUSES = ["NEW", "SOURCING", "QUOTED", "WON", "LOST"];

export default function InquiriesPage() {
  const [status, setStatus] = useState("");
  const [owner, setOwner] = useState("");
  const today = new Date().toISOString().slice(0, 10);
  return (
    <ListPage<Row>
      title="Inquiries"
      subtitle="Customer requests from first contact to won or lost. A customer who has already confirmed needs no inquiry: enter the order without RFQ."
      endpoint="/api/gifts/inquiries"
      actions={<NewButton href="/gifts/inquiries/new" label="New inquiry" permission="gifts:create" />}
      rowFilter={(r) => (!status || r.status === status) && (!owner || (r.ownerName ?? "Not assigned") === owner)}
      above={(rows) => (
        <div className="flex flex-wrap gap-3">
          <SelectField label="Status" value={status} options={[{ value: "", label: `All (${rows.length})` }, ...STATUSES.map((s) => ({ value: s, label: `${humanize(s)} (${rows.filter((r) => r.status === s).length})` }))]} onChange={(e) => setStatus(e.target.value)} className="w-44" />
          <SelectField label="Employee" value={owner} options={[{ value: "", label: "Everyone" }, ...[...new Set(rows.map((r) => r.ownerName ?? "Not assigned"))].sort().map((name) => ({ value: name, label: name }))]} onChange={(e) => setOwner(e.target.value)} className="w-48" />
        </div>
      )}
      rowHref={(r) => `/gifts/inquiries/${r.id}`}
      rowLabel={(r) => r.no}
      searchText={(r) => `${r.no} ${r.customer.name} ${r.company.name} ${r.occasion ?? ""} ${r.ownerName ?? ""} ${r.status}`}
      poOf={(r) => r.orders.flatMap(poNumbers)}
      columns={[
        { id: "no", header: "Inquiry", cell: (r) => <span className="font-mono text-xs font-semibold">{r.no}</span>, sortValue: (r) => r.no },
        { id: "date", header: "Date", cell: (r) => date(r.date), sortValue: (r) => r.date, hideBelow: "sm" },
        { id: "customer", header: "Customer", cell: (r) => <span className="flex flex-col"><span>{r.customer.name}</span>{r.occasion && <span className="text-xs text-ink-faint">{r.occasion}</span>}</span>, sortValue: (r) => r.customer.name },
        { id: "po", header: "PO number", cell: (r) => <PoCell pos={r.orders.flatMap(poNumbers)} />, sortValue: (r) => r.orders.flatMap(poNumbers)[0] ?? "", hideBelow: "md" },
        { id: "company", header: "Ordered By", cell: (r) => r.company.name, sortValue: (r) => r.company.name, hideBelow: "lg" },
        { id: "owner", header: "Employee", cell: (r) => r.ownerName ?? "—", sortValue: (r) => r.ownerName ?? "", hideBelow: "md" },
        {
          id: "due",
          header: "Quotation Submission",
          cell: (r) => (r.dueDate ? <span className={["NEW", "SOURCING"].includes(r.status) && r.dueDate.slice(0, 10) < today ? "font-medium text-danger" : ""}>{date(r.dueDate)}</span> : "—"),
          sortValue: (r) => r.dueDate ?? "",
          hideBelow: "md",
        },
        {
          id: "followUp",
          header: "Follow-up",
          cell: (r) => (r.followUpDate ? <span className={["NEW", "SOURCING", "QUOTED"].includes(r.status) && r.followUpDate.slice(0, 10) < today ? "font-medium text-danger" : ""}>{date(r.followUpDate)}</span> : "—"),
          sortValue: (r) => r.followUpDate ?? "",
          hideBelow: "lg",
        },
        { id: "items", header: "Items", cell: (r) => <Num>{r.itemCount}{r.missingSpecs > 0 && <span className="ml-1 text-xs text-warning" title="Items without specifications">({r.missingSpecs} no spec)</span>}</Num>, sortValue: (r) => r.itemCount, className: "text-right", hideBelow: "lg" },
        { id: "cost", header: "Est. cost", cell: (r) => <Num>{money(r.estCost)}</Num>, sortValue: (r) => r.estCost, className: "text-right", hideBelow: "lg" },
        { id: "status", header: "Status", cell: (r) => <Status status={r.status} />, sortValue: (r) => r.status },
      ]}
    />
  );
}
