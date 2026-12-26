"use client";

import { ListPage, NewButton, Num, Status } from "@/components/erp/kit";

interface Row {
  id: string;
  code: string;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  creditDays: number;
  isActive: boolean;
}

export default function CustomersPage() {
  return (
    <ListPage<Row>
      title="Customers"
      endpoint="/api/masters/customers"
      actions={<NewButton href="/masters/customers/new" label="New customer" permission="masters:create" />}
      rowHref={(r) => `/masters/customers/${r.id}`}
      rowLabel={(r) => r.name}
      searchText={(r) => `${r.code} ${r.name} ${r.contactPerson ?? ""} ${r.phone ?? ""} ${r.email ?? ""}`}
      columns={[
        { id: "code", header: "Customer no.", cell: (r) => <span className="font-mono text-xs font-semibold">{r.code}</span>, sortValue: (r) => r.code, hideBelow: "sm" },
        { id: "name", header: "Name", cell: (r) => r.name, sortValue: (r) => r.name },
        { id: "contact", header: "Contact", cell: (r) => <span className="flex flex-col"><span>{r.contactPerson ?? "—"}</span><span className="text-xs text-ink-faint">{[r.phone, r.email].filter(Boolean).join(" · ")}</span></span>, hideBelow: "md" },
        { id: "credit", header: "Credit days", cell: (r) => <Num>{r.creditDays}</Num>, sortValue: (r) => r.creditDays, className: "text-right", hideBelow: "lg" },
        { id: "status", header: "Status", cell: (r) => <Status status={r.isActive ? "APPROVED" : "CLOSED"} label={r.isActive ? "Active" : "Inactive"} /> },
      ]}
    />
  );
}
