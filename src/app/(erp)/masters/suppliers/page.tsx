"use client";

import { ListPage, NewButton, Status } from "@/components/erp/kit";

interface Row {
  id: string;
  code: string;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  country: string | null;
  paymentTerms: string | null;
  isActive: boolean;
}

export default function SuppliersPage() {
  return (
    <ListPage<Row>
      title="Suppliers"
      endpoint="/api/masters/suppliers"
      actions={<NewButton href="/masters/suppliers/new" label="New supplier" permission="masters:create" />}
      rowHref={(r) => `/masters/suppliers/${r.id}`}
      rowLabel={(r) => r.name}
      searchText={(r) => `${r.code} ${r.name} ${r.contactPerson ?? ""} ${r.phone ?? ""} ${r.country ?? ""}`}
      columns={[
        { id: "code", header: "Code", cell: (r) => <span className="font-mono text-xs font-semibold">{r.code}</span>, sortValue: (r) => r.code, hideBelow: "sm" },
        { id: "name", header: "Name", cell: (r) => r.name, sortValue: (r) => r.name },
        { id: "contact", header: "Contact", cell: (r) => <span className="flex flex-col"><span>{r.contactPerson ?? "—"}</span><span className="text-xs text-ink-faint">{r.phone}</span></span>, hideBelow: "md" },
        { id: "country", header: "Country", cell: (r) => r.country ?? "—", sortValue: (r) => r.country ?? "", hideBelow: "lg" },
        { id: "terms", header: "Payment terms", cell: (r) => <span className="text-ink-muted">{r.paymentTerms ?? ""}</span>, hideBelow: "lg" },
        { id: "status", header: "Status", cell: (r) => <Status status={r.isActive ? "APPROVED" : "CLOSED"} label={r.isActive ? "Active" : "Inactive"} /> },
      ]}
    />
  );
}
