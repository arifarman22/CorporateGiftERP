"use client";

import { useState } from "react";
import { ListPage, NewButton, Status } from "@/components/erp/kit";
import { SelectField } from "@/components/ui/form-field";
import { SUPPLIER_TYPES, type SupplierType } from "@/lib/supplier-type";

interface Row {
  id: string;
  code: string;
  type: SupplierType;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  country: string | null;
  paymentTerms: string | null;
  isActive: boolean;
}

const typeLabel = (type: SupplierType) => SUPPLIER_TYPES.find((t) => t.value === type)!.label;

export default function SuppliersPage() {
  const [type, setType] = useState("");
  return (
    <ListPage<Row>
      title="Suppliers"
      endpoint="/api/masters/suppliers"
      actions={<NewButton href="/masters/suppliers/new" label="New supplier" permission="masters:create" />}
      rowFilter={(r) => !type || r.type === type}
      above={(rows) => <SelectField label="Type" value={type} options={[{ value: "", label: `Local and imported (${rows.length})` }, ...SUPPLIER_TYPES.map((t) => ({ value: t.value, label: `${t.label} (${rows.filter((r) => r.type === t.value).length})` }))]} onChange={(e) => setType(e.target.value)} className="w-52" />}
      rowHref={(r) => `/masters/suppliers/${r.id}`}
      rowLabel={(r) => r.name}
      searchText={(r) => `${r.code} ${r.name} ${typeLabel(r.type)} ${r.contactPerson ?? ""} ${r.phone ?? ""} ${r.country ?? ""}`}
      columns={[
        { id: "code", header: "Code", cell: (r) => <span className="font-mono text-xs font-semibold">{r.code}</span>, sortValue: (r) => r.code, hideBelow: "sm" },
        { id: "name", header: "Name", cell: (r) => r.name, sortValue: (r) => r.name },
        { id: "type", header: "Type", cell: (r) => typeLabel(r.type), sortValue: (r) => r.type, hideBelow: "sm" },
        { id: "contact", header: "Contact", cell: (r) => <span className="flex flex-col"><span>{r.contactPerson ?? "—"}</span><span className="text-xs text-ink-faint">{r.phone}</span></span>, hideBelow: "md" },
        { id: "country", header: "Country", cell: (r) => r.country ?? "—", sortValue: (r) => r.country ?? "", hideBelow: "lg" },
        { id: "terms", header: "Payment terms", cell: (r) => <span className="text-ink-muted">{r.paymentTerms ?? ""}</span>, hideBelow: "lg" },
        { id: "status", header: "Status", cell: (r) => <Status status={r.isActive ? "APPROVED" : "CLOSED"} label={r.isActive ? "Active" : "Inactive"} /> },
      ]}
    />
  );
}
