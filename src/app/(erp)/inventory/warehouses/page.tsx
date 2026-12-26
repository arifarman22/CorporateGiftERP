"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { ListPage, post, put, Status, useAction } from "@/components/erp/kit";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { CheckboxField, TextAreaField, TextField } from "@/components/ui/form-field";
import { useSession } from "@/lib/auth/session";

interface Row {
  id: string;
  code: string;
  name: string;
  address: string | null;
  isActive: boolean;
}

export default function WarehousesPage() {
  const { can } = useSession();
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  return (
    <ListPage<Row>
      title="Warehouses"
      endpoint="/api/masters/warehouses"
      actions={(reload) => (
        <>
          {can("inventory:create") && (
            <Button variant="primary" onClick={() => setEditing("new")}>
              <Plus aria-hidden="true" className="size-3.5" />
              New warehouse
            </Button>
          )}
          {editing && <WarehouseDialog row={editing === "new" ? null : editing} onClose={(saved) => { setEditing(null); if (saved) reload(); }} />}
        </>
      )}
      rowLabel={(r) => r.name}
      searchText={(r) => `${r.code} ${r.name} ${r.address ?? ""}`}
      columns={[
        { id: "code", header: "Code", cell: (r) => <span className="font-mono text-xs font-semibold">{r.code}</span>, sortValue: (r) => r.code },
        { id: "name", header: "Name", cell: (r) => r.name, sortValue: (r) => r.name },
        { id: "address", header: "Address", cell: (r) => <span className="text-ink-muted">{r.address ?? ""}</span>, hideBelow: "md" },
        { id: "status", header: "Status", cell: (r) => <Status status={r.isActive ? "APPROVED" : "CLOSED"} label={r.isActive ? "Active" : "Inactive"} /> },
        {
          id: "edit",
          header: "",
          cell: (r) =>
            can("inventory:edit") && (
              <Button size="sm" onClick={(e) => { e.stopPropagation(); setEditing(r); }}>
                Edit
              </Button>
            ),
        },
      ]}
    />
  );
}

function WarehouseDialog({ row, onClose }: { row: Row | null; onClose: (saved: boolean) => void }) {
  const { pending, act } = useAction();
  const [f, setF] = useState({ code: row?.code ?? "", name: row?.name ?? "", address: row?.address ?? "", isActive: row?.isActive ?? true });
  return (
    <Dialog
      open
      title={row ? `Edit ${row.name}` : "New warehouse"}
      onClose={() => onClose(false)}
      onSubmit={async (e) => {
        e.preventDefault();
        if (await act("save", () => (row ? put(`/api/masters/warehouses/${row.id}`, f) : post("/api/masters/warehouses", f)), "Warehouse saved")) onClose(true);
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
      <div className="flex flex-col gap-4">
        <TextField label="Code" required={!!row} hint={row ? undefined : "Leave empty for the next number"} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} />
        <TextField label="Name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <TextAreaField label="Address" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} rows={2} />
        <CheckboxField label="Active" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} />
      </div>
    </Dialog>
  );
}
