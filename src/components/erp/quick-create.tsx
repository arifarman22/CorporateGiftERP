"use client";

import { Plus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { SelectField, TextAreaField, TextField } from "@/components/ui/form-field";
import { useSession } from "@/lib/auth/session";
import { cn } from "@/lib/cn";
import { ROLE_LABELS, ROLES, type Permission } from "@/lib/permissions";
import { PACKAGING_CATEGORY } from "@/lib/cost-types";
import { SUPPLIER_TYPES } from "@/lib/supplier-type";
import { plainNumber } from "@/lib/form-check";
import { todayIso } from "@/lib/validation";
import { post, useAction } from "./kit";
import { refreshLookups } from "./lookups";

type Field = { key: string; label: string; required?: boolean; type?: string; hint?: string; rows?: number };
const KINDS = {
  warehouse: {
    title: "New warehouse",
    path: "/api/masters/warehouses",
    may: ["inventory:create", "purchase:create"] as Permission[],
    fields: [{ key: "name", label: "Name", required: true }, { key: "address", label: "Address", rows: 2 }] as Field[],
  },
  packaging: {
    title: "New packaging item",
    path: "/api/masters/products",
    may: ["masters:create"] as Permission[],
    fields: [{ key: "name", label: "Name", required: true, hint: "With the size, for example Carton 5 ply 18×12×12" }, { key: "unit", label: "Unit", required: true, hint: "pcs, roll, kg …" }] as Field[],
  },
  supplier: {
    title: "New supplier",
    path: "/api/masters/suppliers",
    may: ["masters:create"] as Permission[],
    fields: [{ key: "name", label: "Name", required: true }, { key: "contactPerson", label: "Contact person" }, { key: "phone", label: "Phone", type: "tel" }, { key: "address", label: "Address", rows: 2 }] as Field[],
  },
  company: {
    title: "New company",
    path: "/api/masters/companies",
    may: ["masters:create"] as Permission[],
    fields: [{ key: "name", label: "Company name", required: true }, { key: "phone", label: "Phone", type: "tel" }, { key: "email", label: "Email", type: "email" }, { key: "binNo", label: "BIN (VAT registration)" }, { key: "address", label: "Address", rows: 2, hint: "Printed on its documents. Add the logo later under Our Companies" }] as Field[],
  },
  account: {
    title: "New bank account",
    path: "/api/finance/money",
    may: ["finance:create"] as Permission[],
    fields: [{ key: "name", label: "Account name", required: true, hint: "For example City Bank" }, { key: "accountNo", label: "Account number" }, { key: "opening", label: "Balance now (BDT)", hint: "What is in it today" }] as Field[],
  },
  employee: {
    title: "New employee",
    path: "/api/admin/users",
    may: ["admin:create"] as Permission[],
    fields: [
      { key: "name", label: "Name", required: true },
      { key: "phone", label: "Mobile number", required: true, type: "tel", hint: "Used to sign in" },
      { key: "password", label: "Password", required: true, type: "password", hint: "At least 8 characters. Give it to the employee" },
    ] as Field[],
  },
};

/** Puts a "+" beside a picker to add a missing warehouse, packaging item, supplier, company of ours, bank account or employee without leaving the form. */
export function WithCreate({ kind, onCreated, children, label = "New", className = "mt-5 h-9" }: { kind: keyof typeof KINDS; onCreated: (id: string) => void; children: ReactNode; label?: string; className?: string }) {
  const { can } = useSession();
  const [open, setOpen] = useState(false);
  const { title, may } = KINDS[kind];
  if (!may.some((p) => can(p))) return children;
  return (
    <div className="flex items-start gap-1.5 [&>:first-child]:min-w-0 [&>:first-child]:flex-1">
      {children}
      <Button className={cn("shrink-0", className)} aria-label={title} title={title} onClick={() => setOpen(true)}>
        <Plus aria-hidden="true" className="size-3.5" />
        {label}
      </Button>
      {open &&
        createPortal(
          <CreateDialog
            kind={kind}
            onClose={(id) => {
              setOpen(false);
              if (!id) return;
              refreshLookups();
              onCreated(id);
            }}
          />,
          document.body,
        )}
    </div>
  );
}

function CreateDialog({ kind, onClose }: { kind: keyof typeof KINDS; onClose: (id?: string) => void }) {
  const { title, path, fields } = KINDS[kind];
  const { pending, act } = useAction();
  const { user } = useSession();
  const [f, setF] = useState<Record<string, string>>(kind === "employee" ? { role: "SALES_OFFICER" } : kind === "account" ? { date: todayIso() } : kind === "packaging" ? { unit: "pcs", category: PACKAGING_CATEGORY } : kind === "supplier" ? { type: "LOCAL" } : {});
  return (
    <Dialog
      open
      title={title}
      onClose={() => onClose()}
      onSubmit={async () => {
        const saved = await act("save", () => post<{ id: string }>(path, f.opening ? { ...f, opening: plainNumber(f.opening) } : { ...f, opening: undefined }), `${title.replace("New ", "").replace(/^./, (c) => c.toUpperCase())} added`);
        if (saved) onClose(saved.id);
      }}
      footer={
        <>
          <Button onClick={() => onClose()}>Cancel</Button>
          <Button type="submit" variant="primary" loading={pending === "save"}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {fields.map(({ key, rows, ...field }) =>
          rows ? (
            <TextAreaField key={key} {...field} rows={rows} value={f[key] ?? ""} onChange={(e) => setF({ ...f, [key]: e.target.value })} />
          ) : (
            <TextField key={key} {...field} autoComplete={field.type === "password" ? "new-password" : "off"} value={f[key] ?? ""} onChange={(e) => setF({ ...f, [key]: e.target.value })} />
          ),
        )}
        {kind === "supplier" && <SelectField label="Type" required value={f.type} options={SUPPLIER_TYPES.map((t) => ({ value: t.value, label: `${t.label} (${t.series} …)` }))} onChange={(e) => setF({ ...f, type: e.target.value })} hint="Gives the supplier number. Imported: offers also ask for freight, duty and tax" />}
        {kind === "employee" && (
          <SelectField label="Role" required value={f.role} options={ROLES.filter((r) => r !== "OWNER" || user?.role === "OWNER").map((r) => ({ value: r, label: ROLE_LABELS[r] }))} onChange={(e) => setF({ ...f, role: e.target.value })} hint="Decides what this person can see and do" />
        )}
      </div>
    </Dialog>
  );
}
