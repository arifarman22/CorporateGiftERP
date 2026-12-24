"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { humanize, ListPage, money, Num, post, put, useAction, useApi } from "@/components/erp/kit";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { CheckboxField, SelectField, TextField } from "@/components/ui/form-field";
import { useSession } from "@/lib/auth/session";

interface Account {
  id: string;
  code: string;
  name: string;
  type: string;
  parentId: string | null;
  isGroup: boolean;
  isSystem: boolean;
  isActive: boolean;
  balance: number;
}

/** Natural sign: assets/expenses debit-positive, the rest credit-positive. */
const natural = (a: Account) => (a.type === "ASSET" || a.type === "EXPENSE" ? a.balance : -a.balance);

export default function AccountsPage() {
  const { can } = useSession();
  const [editing, setEditing] = useState<Account | "new" | null>(null);
  return (
    <ListPage<Account>
      title="Chart of accounts"
      subtitle="System accounts (used by automatic postings) keep their code and type."
      endpoint="/api/finance/accounts"
      actions={(reload) => (
        <>
          {can("finance:approve") && (
            <Button variant="primary" onClick={() => setEditing("new")}>
              <Plus aria-hidden="true" className="size-3.5" />
              New account
            </Button>
          )}
          {editing && <AccountDialog account={editing === "new" ? null : editing} onClose={(saved) => { setEditing(null); if (saved) reload(); }} />}
        </>
      )}
      rowLabel={(r) => `${r.code} ${r.name}`}
      searchText={(r) => `${r.code} ${r.name} ${r.type}`}
      columns={[
        { id: "code", header: "Code", cell: (r) => <span className="font-mono text-xs font-semibold">{r.code}</span>, sortValue: (r) => r.code },
        {
          id: "name",
          header: "Account",
          cell: (r) => (
            <span className={r.isGroup ? "font-semibold" : r.parentId ? "pl-4" : ""}>
              {r.isGroup ? r.name : <Link href={`/finance/reports/ledger?accountId=${r.id}`} className="hover:text-accent-strong hover:underline">{r.name}</Link>}
              {!r.isActive && <span className="ml-2 text-xs text-ink-faint">inactive</span>}
            </span>
          ),
          sortValue: (r) => r.name,
        },
        { id: "type", header: "Type", cell: (r) => humanize(r.type), sortValue: (r) => r.type, hideBelow: "sm" },
        { id: "balance", header: "Balance", cell: (r) => (r.isGroup ? null : <Num tone={natural(r) < 0 ? "bad" : undefined}>{money(natural(r))}</Num>), sortValue: (r) => natural(r), className: "text-right" },
        {
          id: "edit",
          header: "",
          cell: (r) =>
            can("finance:approve") && (
              <Button size="sm" onClick={(e) => { e.stopPropagation(); setEditing(r); }}>
                Edit
              </Button>
            ),
        },
      ]}
    />
  );
}

function AccountDialog({ account, onClose }: { account: Account | null; onClose: (saved: boolean) => void }) {
  const groups = (useApi<Account[]>("/api/finance/accounts", { live: false }).data ?? []).filter((a) => a.isGroup);
  const { pending, act } = useAction();
  const [f, setF] = useState({ code: account?.code ?? "", name: account?.name ?? "", type: account?.type ?? "EXPENSE", parentId: account?.parentId ?? "", isGroup: account?.isGroup ?? false, isActive: account?.isActive ?? true });
  const locked = !!account?.isSystem;
  return (
    <Dialog
      open
      title={account ? `Edit ${account.code}` : "New account"}
      description={locked ? "System account: only the name and active flag can change." : undefined}
      onClose={() => onClose(false)}
      onSubmit={async (e) => {
        e.preventDefault();
        if (await act("save", () => (account ? put(`/api/finance/accounts/${account.id}`, f) : post("/api/finance/accounts", f)), "Account saved")) onClose(true);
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
        <TextField label="Code" required disabled={locked} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} />
        <TextField label="Name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <SelectField label="Type" required disabled={locked} value={f.type} options={["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"].map((t) => ({ value: t, label: humanize(t) }))} onChange={(e) => setF({ ...f, type: e.target.value })} />
        <SelectField label="Under group" value={f.parentId} options={[{ value: "", label: "None" }, ...groups.filter((g) => g.type === f.type && g.id !== account?.id).map((g) => ({ value: g.id, label: `${g.code} ${g.name}` }))]} onChange={(e) => setF({ ...f, parentId: e.target.value })} />
        <CheckboxField label="Group (heading, no postings)" disabled={locked} checked={f.isGroup} onChange={(e) => setF({ ...f, isGroup: e.target.checked })} />
        <CheckboxField label="Active" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} />
      </div>
    </Dialog>
  );
}
