"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { ListPage, post, put, Status, useAction } from "@/components/erp/kit";
import { refreshLookups } from "@/components/erp/lookups";
import { ProductPhoto } from "@/components/erp/product-photo";
import { uploadFiles } from "@/components/erp/proof-files";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { CheckboxField, TextAreaField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { useSession } from "@/lib/auth/session";

interface Row {
  id: string;
  code: string;
  name: string;
  address: string | null;
  registeredAddress: string | null;
  phone: string | null;
  email: string | null;
  binNo: string | null;
  logoUrl: string | null;
  isDefault: boolean;
  isActive: boolean;
}

export default function CompaniesPage() {
  const { can } = useSession();
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  return (
    <ListPage<Row>
      title="Our companies"
      subtitle="The companies you do business as. The one chosen under Ordered By is printed on the quotation, PO, challan, invoice and receipt."
      endpoint="/api/masters/companies"
      actions={(reload) => (
        <>
          {can("masters:create") && (
            <Button variant="primary" onClick={() => setEditing("new")}>
              <Plus aria-hidden="true" className="size-3.5" />
              New company
            </Button>
          )}
          {editing && <CompanyDialog row={editing === "new" ? null : editing} onClose={(saved) => { setEditing(null); if (saved) reload(); }} />}
        </>
      )}
      rowLabel={(r) => r.name}
      searchText={(r) => `${r.code} ${r.name} ${r.address ?? ""} ${r.phone ?? ""} ${r.binNo ?? ""}`}
      columns={[
        { id: "code", header: "Short code", cell: (r) => <span className="font-mono text-xs font-semibold">{r.code}</span>, sortValue: (r) => r.code },
        { id: "name", header: "Name", cell: (r) => <span className="flex flex-col"><span>{r.name}</span>{r.isDefault && <span className="text-xs text-ink-faint">Main company</span>}</span>, sortValue: (r) => r.name },
        { id: "phone", header: "Phone", cell: (r) => r.phone ?? "—", hideBelow: "md" },
        { id: "bin", header: "BIN", cell: (r) => r.binNo ?? "—", hideBelow: "lg" },
        { id: "address", header: "Address", cell: (r) => <span className="text-ink-muted">{r.address ?? ""}</span>, hideBelow: "md" },
        { id: "status", header: "Status", cell: (r) => <Status status={r.isActive ? "APPROVED" : "CLOSED"} label={r.isActive ? "Active" : "Inactive"} /> },
        {
          id: "edit",
          header: "",
          cell: (r) =>
            can("masters:edit") && (
              <Button size="sm" onClick={(e) => { e.stopPropagation(); setEditing(r); }}>
                Edit
              </Button>
            ),
        },
      ]}
    />
  );
}

function CompanyDialog({ row, onClose }: { row: Row | null; onClose: (saved: boolean) => void }) {
  const { can } = useSession();
  const { pending, act } = useAction();
  const [f, setF] = useState({ code: row?.code ?? "", name: row?.name ?? "", address: row?.address ?? "", registeredAddress: row?.registeredAddress ?? "", phone: row?.phone ?? "", email: row?.email ?? "", binNo: row?.binNo ?? "", isActive: row?.isActive ?? true });
  const [logo, setLogo] = useState<File | null>(null);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  return (
    <Dialog
      open
      size="lg"
      title={row ? `Edit ${row.name}` : "New company"}
      onClose={() => onClose(false)}
      onSubmit={async (e) => {
        e.preventDefault();
        const saved = await act("save", async () => {
          // The logo is a file of the company, so it is attached first and then linked.
          if (row) return put<Row>(`/api/masters/companies/${row.id}`, { ...f, ...(logo ? { logoUrl: await uploadLogo(row.id, logo) } : {}) });
          return post<Row>("/api/masters/companies", f);
        }, "Company saved");
        if (!saved) return;
        refreshLookups();
        onClose(true);
      }}
      footer={
        <>
          <Button onClick={() => onClose(false)}>Cancel</Button>
          <Button type="submit" variant="primary" loading={pending === "save"}>
            Save
          </Button>
        </>
      }
    >
      <FieldGrid>
        <TextField label="Company name" required value={f.name} onChange={(e) => set({ name: e.target.value })} />
        <TextField label="Short code" required={!!row} hint={`In quotation numbers, such as ${f.code || "PL"}/QTD/2026/001${row ? "" : ". Empty = the initials"}`} value={f.code} onChange={(e) => set({ code: e.target.value.toUpperCase() })} />
        <TextField label="Phone" value={f.phone} onChange={(e) => set({ phone: e.target.value })} />
        <TextField label="Email" type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} />
        <TextField label="BIN (VAT registration)" value={f.binNo} onChange={(e) => set({ binNo: e.target.value })} />
        {row && !row.isDefault ? <CheckboxField label="Active" hint="An inactive company can no longer be chosen" checked={f.isActive} onChange={(e) => set({ isActive: e.target.checked })} /> : <span />}
        <TextAreaField label="Address" value={f.address} onChange={(e) => set({ address: e.target.value })} rows={3} />
        <TextAreaField label="Registered address" hint="Bottom right of the quotation" value={f.registeredAddress} onChange={(e) => set({ registeredAddress: e.target.value })} rows={3} />
        {row && can("masters:edit") ? (
          <div className="flex items-start gap-3 md:col-span-2">
            {row.logoUrl && <ProductPhoto src={row.logoUrl} name={row.name} className="size-16 bg-white object-contain" />}
            <label className="flex flex-col gap-1 text-xs font-semibold text-ink-muted">
              Logo
              <input type="file" accept="image/png,image/jpeg,image/webp" className="text-[13px] font-normal text-ink file:mr-3 file:h-9 file:rounded file:border file:border-line-strong file:bg-surface file:px-3" onChange={(e) => setLogo(e.target.files?.[0] ?? null)} />
              <span className="font-normal text-ink-faint">Printed at the top of the documents. {row.isDefault ? "Without one the Pharma Logics letterhead is used." : "Without one the company name is printed."}</span>
            </label>
          </div>
        ) : (
          <p className="text-xs text-ink-faint md:col-span-2">Save the company first, then choose Edit to add its logo.</p>
        )}
      </FieldGrid>
    </Dialog>
  );
}

async function uploadLogo(companyId: string, file: File) {
  const [saved] = await uploadFiles("COMPANY", companyId, [file]);
  return `/api/common/attachments/${saved.id}`;
}
