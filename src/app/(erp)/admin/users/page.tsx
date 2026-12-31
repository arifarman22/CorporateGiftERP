"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { del, ListPage, post, put, Status, useAction } from "@/components/erp/kit";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { CheckboxField, SelectField, TextField } from "@/components/ui/form-field";
import { useSession } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { ROLE_LABELS, ROLES, type RoleName } from "@/lib/permissions";

interface User {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  role: RoleName;
  isActive: boolean;
  lastLoginAt: string | null;
  totpEnabledAt: string | null;
  needsTwoFactor: boolean;
}

export default function UsersPage() {
  const { can, user: me } = useSession();
  const [editing, setEditing] = useState<User | "new" | null>(null);
  return (
    <ListPage<User>
      title="Employees and users"
      subtitle="Each role sees only its modules; cost, margin and finance figures are hidden by the server for roles without that right."
      endpoint="/api/admin/users"
      actions={(reload) => (
        <>
          {can("admin:create") && (
            <Button variant="primary" onClick={() => setEditing("new")}>
              <Plus aria-hidden="true" className="size-3.5" />
              New employee
            </Button>
          )}
          {editing && <UserDialog user={editing === "new" ? null : editing} self={editing !== "new" && editing.id === me?.id} onClose={(saved) => { setEditing(null); if (saved) reload(); }} />}
        </>
      )}
      rowLabel={(r) => r.name}
      searchText={(r) => `${r.name} ${r.phone} ${r.email ?? ""} ${ROLE_LABELS[r.role]}`}
      columns={[
        { id: "name", header: "Name", cell: (r) => <span className="flex flex-col"><span>{r.name}</span><span className="text-xs text-ink-faint">{r.email}</span></span>, sortValue: (r) => r.name },
        { id: "phone", header: "Phone (login)", cell: (r) => <span className="font-mono text-xs">{r.phone}</span>, hideBelow: "sm" },
        { id: "role", header: "Role", cell: (r) => ROLE_LABELS[r.role] ?? r.role, sortValue: (r) => r.role },
        { id: "last", header: "Last sign-in", cell: (r) => (r.lastLoginAt ? formatDateTime(r.lastLoginAt) : "Never"), sortValue: (r) => r.lastLoginAt ?? "", hideBelow: "md" },
        { id: "2fa", header: "Two-factor", cell: (r) => (r.needsTwoFactor ? (r.totpEnabledAt ? "On" : "Set up at next sign-in") : "Off"), hideBelow: "lg" },
        { id: "status", header: "Status", cell: (r) => <Status status={r.isActive ? "APPROVED" : "CLOSED"} label={r.isActive ? "Active" : "Inactive"} /> },
        {
          id: "edit",
          header: "",
          cell: (r) =>
            can("admin:edit") && (me?.role === "OWNER" || r.role !== "OWNER") && (
              <Button size="sm" onClick={(e) => { e.stopPropagation(); setEditing(r); }}>
                Edit
              </Button>
            ),
        },
      ]}
    />
  );
}

function UserDialog({ user, self, onClose }: { user: User | null; self: boolean; onClose: (saved: boolean) => void }) {
  const { user: me } = useSession();
  const { pending, act } = useAction();
  const [f, setF] = useState({ name: user?.name ?? "", phone: user?.phone ?? "", email: user?.email ?? "", role: user?.role ?? "SALES_OFFICER", isActive: user?.isActive ?? true, password: "" });
  return (
    <Dialog
      open
      title={user ? `Edit ${user.name}` : "New employee"}
      description={user ? "Changing the role, deactivating or setting a password signs the user out everywhere." : undefined}
      onClose={() => onClose(false)}
      onSubmit={async (e) => {
        e.preventDefault();
        if (await act("save", () => (user ? put(`/api/admin/users/${user.id}`, f) : post("/api/admin/users", f)), "Employee saved")) onClose(true);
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
        <TextField label="Name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <TextField label="Mobile number" required type="tel" autoComplete="off" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} hint="Used to sign in" />
        <TextField label="Email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <SelectField label="Role" required disabled={self} value={f.role} options={ROLES.filter((r) => r !== "OWNER" || me?.role === "OWNER").map((r) => ({ value: r, label: ROLE_LABELS[r] }))} onChange={(e) => setF({ ...f, role: e.target.value as RoleName })} />
        <TextField label={user ? "New password" : "Password"} required={!user} type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} hint={user ? "Leave empty to keep the current password" : "At least 8 characters"} />
        {user?.needsTwoFactor && user.totpEnabledAt && !self && (
          <div className="flex items-center justify-between gap-3 text-[13px] text-ink-muted">
            Lost phone? A reset signs the user out and shows a new QR code at the next sign-in.
            <Button loading={pending === "2fa"} onClick={() => void act("2fa", async () => { await del(`/api/admin/users/${user.id}/two-factor`); return true; }, "Two-factor login reset").then((done) => done && onClose(true))}>
              Reset two-factor
            </Button>
          </div>
        )}
        <CheckboxField label="Active" disabled={self} checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} />
      </div>
    </Dialog>
  );
}
