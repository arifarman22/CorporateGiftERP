"use client";

import { ArrowLeftRight, ListChecks, Pencil, Plus, Scale } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { CompanyChoice } from "@/components/erp/company-field";
import { FormDialog, type Close } from "@/components/erp/form-dialog";
import { date, LineTable, money, Panel, post, put, Td } from "@/components/erp/kit";
import { accountLabel, refreshLookups, useLookups } from "@/components/erp/lookups";
import { ReportPage, type ReportFilter } from "@/components/erp/report";
import { Button, buttonClasses } from "@/components/ui/button";
import { CheckboxField, SelectField, TextField } from "@/components/ui/form-field";
import { useSession } from "@/lib/auth/session";
import { cn } from "@/lib/cn";
import { MONEY_FMT } from "@/lib/export";
import { NUMBER, POSITIVE } from "@/lib/form-check";
import { todayIso } from "@/lib/validation";

interface Account {
  id: string;
  code: string;
  name: string;
  accountNo: string | null;
  isActive: boolean;
  allowOverdraft: boolean;
  opening: number;
  in: number;
  out: number;
  closing: number;
}
interface Row {
  id: string;
  date: string;
  label: string;
  documentNo: string | null;
  href: string;
  party: string | null;
  memo: string | null;
  reversal: boolean;
  /** Plus or minus per account id. */
  changes: Record<string, number>;
  balances: Record<string, number>;
  total: number;
}
interface Book {
  accounts: Account[];
  rows: Row[];
}

const signed = (v: number) => (v > 0 ? `+ ${money(v)}` : `− ${money(-v)}`);
const total = (accounts: Account[], of: (a: Account) => number) => accounts.reduce((t, a) => t + of(a), 0);

export default function MoneyPage() {
  const { can } = useSession();
  const [dialog, setDialog] = useState<null | "account" | "transfer" | "opening">(null);
  const [only, setOnly] = useState<string | null>(null);
  const [editing, setEditing] = useState<Account | null>(null);
  return (
    <ReportPage<Book, Row>
      title="Cash & bank accounts"
      endpoint="/api/finance/money"
      exportRows={(d) => ({
        rows: d.rows,
        columns: [
          { header: "Date", value: (r) => date(r.date) },
          { header: "What happened", value: (r) => r.label },
          { header: "Document", value: (r) => r.documentNo ?? "" },
          { header: "Party", value: (r) => r.party ?? "" },
          ...d.accounts.map((a) => ({ header: a.name, value: (r: Row) => r.changes[a.id] ?? 0, numFmt: MONEY_FMT })),
          { header: "Total in all accounts", value: (r) => r.total, numFmt: MONEY_FMT },
        ],
      })}
      actions={(reload) => {
        const close = (saved: boolean) => {
          setDialog(null);
          if (!saved) return;
          refreshLookups();
          reload();
        };
        return (
          <>
            {can("finance:create") && (
              <>
                <Button variant="primary" onClick={() => setDialog("transfer")}>
                  <ArrowLeftRight aria-hidden="true" className="size-3.5" />
                  Transfer
                </Button>
                <Button onClick={() => setDialog("account")}>
                  <Plus aria-hidden="true" className="size-3.5" />
                  New account
                </Button>
              </>
            )}
            <Link href="/finance/reconciliation" className={buttonClasses()}>
              <ListChecks aria-hidden="true" className="size-3.5" />
              Check bank statement
            </Link>
            {can("finance:approve") && (
              <Button onClick={() => setDialog("opening")}>
                <Scale aria-hidden="true" className="size-3.5" />
                Opening balance
              </Button>
            )}
            {editing && <EditAccountDialog account={editing} onClose={(saved) => { setEditing(null); close(saved); }} />}
            {dialog === "account" && <AccountDialog onClose={close} />}
            {dialog === "transfer" && <TransferDialog onClose={close} />}
            {dialog === "opening" && <OpeningDialog onClose={close} />}
          </>
        );
      }}
    >
      {(d, filter) => <MoneyBook book={d} filter={filter} only={only} setOnly={setOnly} onEdit={can("finance:edit") ? setEditing : undefined} />}
    </ReportPage>
  );
}

/** A card per account and, below, one row per transaction with its plus or minus in the account's column. */
function MoneyBook({ book: d, filter, only, setOnly, onEdit }: { book: Book; filter: ReportFilter; only: string | null; setOnly: (id: string | null) => void; onEdit?: (account: Account) => void }) {
  const accounts = only ? d.accounts.filter((a) => a.id === only) : d.accounts;
  const rows = only ? d.rows.filter((r) => r.changes[only] !== undefined) : d.rows;
  const all: Account = { id: "", code: "", accountNo: null, isActive: true, allowOverdraft: false, name: "All accounts together", opening: total(d.accounts, (a) => a.opening), in: total(d.accounts, (a) => a.in), out: total(d.accounts, (a) => a.out), closing: total(d.accounts, (a) => a.closing) };
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {[...d.accounts, all].map((a) => (
          <div key={a.id} className="relative flex">
          <button type="button" aria-pressed={(only ?? "") === a.id} onClick={() => setOnly(a.id && only !== a.id ? a.id : null)} className={cn("flex w-full cursor-pointer flex-col gap-1 rounded border bg-surface p-3.5 text-left text-[13px] shadow-xs hover:border-accent-strong focus-visible:outline-2", (only ?? "") === a.id ? "border-accent-strong" : "border-line")}>
            <span className="pr-7 font-medium text-ink-muted">
              {a.name}
              {!a.isActive && " (closed)"}
              {a.accountNo && <span className="block text-xs font-normal text-ink-faint">A/C {a.accountNo}</span>}
            </span>
            <span className={cn("text-xl font-semibold tabular-nums", a.closing < 0 && "text-danger")}>{money(a.closing)}</span>
            <CardLine label="Opening" value={money(a.opening)} />
            <CardLine label="In (+)" value={money(a.in)} className="text-success" />
            <CardLine label="Out (−)" value={money(a.out)} className="text-danger" />
          </button>
          {a.id && onEdit && (
            <Button size="sm" variant="ghost" className="absolute top-2 right-2 print:hidden" aria-label={`Edit ${a.name}`} title="Edit account" onClick={() => onEdit(a)}>
              <Pencil aria-hidden="true" className="size-3.5" />
            </Button>
          )}
          </div>
        ))}
      </div>
      <Panel title={only ? `Plus and minus of ${accounts[0]?.name}` : "Plus and minus of every transaction"} flush>
        <LineTable
          head={["Date", "What happened", ...accounts.map((a) => a.name), only ? "Balance after" : "Total after"]}
          foot={
            <tr>
              <Td colSpan={2}>Balance on {date(filter.to)}</Td>
              {accounts.map((a) => <Td key={a.id} num>{money(a.closing)}</Td>)}
              <Td num>{money(only ? (accounts[0]?.closing ?? 0) : all.closing)}</Td>
            </tr>
          }
        >
          <tr className="bg-control/60">
            <Td>{date(filter.from)}</Td>
            <Td className="font-semibold">Opening balance</Td>
            {accounts.map((a) => <Td key={a.id} num>{money(a.opening)}</Td>)}
            <Td num>{money(only ? (accounts[0]?.opening ?? 0) : all.opening)}</Td>
          </tr>
          {rows.map((r) => (
            <tr key={r.id}>
              <Td className="whitespace-nowrap">{date(r.date)}</Td>
              <Td className="min-w-52">
                <Link href={r.href} className="font-medium text-accent-strong hover:underline">{r.label}</Link>
                <span className="block text-xs text-ink-faint">{[r.party, r.documentNo, !r.party && r.memo].filter(Boolean).join(" · ")}</span>
              </Td>
              {accounts.map((a) => {
                const v = r.changes[a.id];
                return <Td key={a.id} num className={v ? cn("font-semibold", v > 0 ? "text-success" : "text-danger") : "text-ink-faint"}>{v ? signed(v) : "—"}</Td>;
              })}
              <Td num>{money(only ? r.balances[only] : r.total)}</Td>
            </tr>
          ))}
        </LineTable>
        {rows.length === 0 && <p className="p-4 text-[13px] text-ink-faint">No money moved in this period.</p>}
      </Panel>
      <p className="text-xs text-ink-faint">Only money that really moved is here. An invoice or goods bought on credit changes no account until it is paid. A transfer is a minus in one account and the same plus in the other, so the total stays.</p>
    </div>
  );
}

function CardLine({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <span className="flex justify-between gap-2 text-xs text-ink-faint">
      {label}
      <span className={cn("tabular-nums", className)}>{value}</span>
    </span>
  );
}

function AccountDialog({ onClose }: { onClose: Close }) {
  const lookups = useLookups();
  const [f, setF] = useState({ name: "", accountNo: "", opening: "", date: todayIso(), companyId: "", allowOverdraft: false });
  return (
    <FormDialog title="New cash or bank account" description="It can then be chosen on every receipt, payment and cost." button="Add account" onSave={() => post("/api/finance/money", { ...f, opening: f.opening || 0 })} onClose={onClose}>
      <TextField label="Account name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. City Bank, bKash" />
      <TextField label="Account number" value={f.accountNo} onChange={(e) => setF({ ...f, accountNo: e.target.value })} />
      <TextField label="Opening balance (BDT)" {...NUMBER} inputMode="decimal" value={f.opening} onChange={(e) => setF({ ...f, opening: e.target.value })} hint="What is in it now" />
      <TextField label="On" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
      <CompanyChoice lookups={lookups} label="Money of" value={f.companyId} onChange={(companyId) => setF({ ...f, companyId })} />
      <CheckboxField label="May go below zero" hint="Only for an overdraft or loan account. Otherwise no more than its balance can be paid" checked={f.allowOverdraft} onChange={(e) => setF({ ...f, allowOverdraft: e.target.checked })} />
    </FormDialog>
  );
}

function EditAccountDialog({ account, onClose }: { account: Account; onClose: Close }) {
  const [f, setF] = useState({ name: account.name, accountNo: account.accountNo ?? "", isActive: account.isActive, allowOverdraft: account.allowOverdraft });
  return (
    <FormDialog title="Edit account" description="The transactions of the account stay as they are." button="Save" onSave={() => put(`/api/finance/money/${account.id}`, f)} onClose={onClose}>
      <TextField label="Account name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      <TextField label="Account number" value={f.accountNo} onChange={(e) => setF({ ...f, accountNo: e.target.value })} />
      <CheckboxField label="May go below zero" hint="Only for an overdraft or loan account" checked={f.allowOverdraft} onChange={(e) => setF({ ...f, allowOverdraft: e.target.checked })} />
      <CheckboxField label="In use" hint="Off: it can no longer be chosen. Only for an empty account" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} />
    </FormDialog>
  );
}

function useAccountOptions() {
  const lookups = useLookups();
  return [{ value: "", label: "Choose an account" }, ...(lookups?.moneyAccounts ?? []).map((a) => ({ value: a.id, label: accountLabel(a) }))];
}

function TransferDialog({ onClose }: { onClose: Close }) {
  const accounts = useAccountOptions();
  const lookups = useLookups();
  const [f, setF] = useState({ fromId: "", toId: "", amount: "", date: todayIso(), reference: "", companyId: "" });
  return (
    <FormDialog title="Transfer between own accounts" description="For example cash put into the bank. It is no income and no cost." button="Transfer" onSave={() => post("/api/finance/money/transfer", f)} onClose={onClose}>
      <SelectField label="From account (−)" required value={f.fromId} options={accounts} onChange={(e) => setF({ ...f, fromId: e.target.value })} />
      <SelectField label="To account (+)" required value={f.toId} options={accounts.filter((a) => !a.value || a.value !== f.fromId)} onChange={(e) => setF({ ...f, toId: e.target.value })} />
      <TextField label="Amount (BDT)" required {...POSITIVE} inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
      <TextField label="Date" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
      <TextField label="Reference" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />
      <CompanyChoice lookups={lookups} label="Money of" value={f.companyId} onChange={(companyId) => setF({ ...f, companyId })} />
    </FormDialog>
  );
}

function OpeningDialog({ onClose }: { onClose: Close }) {
  const accounts = useAccountOptions();
  const lookups = useLookups();
  const [f, setF] = useState({ accountId: "", opening: "", date: todayIso(), companyId: "" });
  return (
    <FormDialog title="Opening balance" description="What was in the account on the day you started with this software. Entering it again replaces the earlier one." button="Save opening balance" onSave={() => post("/api/finance/money/opening", f)} onClose={onClose}>
      <SelectField label="Account" required value={f.accountId} options={accounts} onChange={(e) => setF({ ...f, accountId: e.target.value })} />
      <TextField label="Opening balance (BDT)" required {...NUMBER} inputMode="decimal" value={f.opening} onChange={(e) => setF({ ...f, opening: e.target.value })} />
      <TextField label="On" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
      <CompanyChoice lookups={lookups} label="Money of" value={f.companyId} onChange={(companyId) => setF({ ...f, companyId })} />
    </FormDialog>
  );
}
