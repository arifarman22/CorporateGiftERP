"use client";

import { HandCoins, Plus, UserPlus } from "lucide-react";
import { useState } from "react";
import { CompanyChoice } from "@/components/erp/company-field";
import { FormDialog, type Close } from "@/components/erp/form-dialog";
import { date, LineTable, Loaded, money, Panel, post, put, Stat, Status, Td, useAction, useApi } from "@/components/erp/kit";
import { options, useLookups, usualAccount } from "@/components/erp/lookups";
import { MoneyFields } from "@/components/erp/money-fields";
import { ReasonDialog } from "@/components/erp/reason-dialog";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Checkbox, CheckboxField, SearchSelectField, TextField } from "@/components/ui/form-field";
import { useSession } from "@/lib/auth/session";
import { cn } from "@/lib/cn";
import { plainNumber, POSITIVE } from "@/lib/form-check";
import { round2 } from "@/lib/money";
import { addMonths, monthName } from "@/lib/months";
import { toDateInput, todayIso } from "@/lib/validation";

interface Employee {
  id: string;
  name: string;
  designation: string | null;
  phone: string | null;
  companyId: string | null;
  company: { name: string } | null;
  joinedAt: string | null;
  salary: number;
  isActive: boolean;
  /** Given and not taken back yet. */
  advance: number;
}
interface Item {
  id: string;
  employeeId: string;
  employee: { name: string; designation: string | null };
  salary: number;
  bonus: number;
  deduction: number;
  tax: number;
  advance: number;
  net: number;
  paymentId: string | null;
}
interface Run {
  id: string;
  no: string;
  month: string;
  notes: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  total: number;
  unpaid: number;
  items: Item[];
  payments: { id: string; no: string; date: string; amount: number; cancelledAt: string | null; account: { name: string } }[];
}
interface Advance {
  id: string;
  no: string;
  date: string;
  amount: number;
  notes: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  employee: { name: string };
  account: { name: string };
}
interface Payroll {
  employees: Employee[];
  runs: Run[];
  advances: Advance[];
}
type DialogState = null | "sheet" | "advance" | "employee" | { edit: Employee } | { pay: Run } | { cancel: { path: string; no: string; label: string } };

export default function PayrollPage() {
  const { can } = useSession();
  const { act } = useAction();
  const state = useApi<Payroll>("/api/finance/payroll");
  const [dialog, setDialog] = useState<DialogState>(null);
  const [openRun, setOpenRun] = useState<string | null>(null);
  const close: Close = (saved) => {
    setDialog(null);
    if (saved) state.reload();
  };
  const cancelButton = (path: string, no: string, label: string, text = "Cancel") => can("finance:approve") && <Button size="sm" variant="ghost" onClick={() => setDialog({ cancel: { path, no, label } })}>{text}</Button>;
  return (
    <PageContainer>
      <PageHead
        title="Salaries"
        subtitle="Make the salary sheet of a month, then pay it. The cost is shared over the month's orders like rent. Do not enter salaries under Office Costs as well."
        actions={
          <>
            <Button onClick={() => setDialog("employee")}>
              <UserPlus aria-hidden="true" className="size-3.5" />
              New employee
            </Button>
            <Button onClick={() => setDialog("advance")}>
              <HandCoins aria-hidden="true" className="size-3.5" />
              Give advance
            </Button>
            <Button variant="primary" onClick={() => setDialog("sheet")}>
              <Plus aria-hidden="true" className="size-3.5" />
              Salary sheet
            </Button>
          </>
        }
      />
      <Loaded state={state}>
        {(d) => {
          const active = d.employees.filter((e) => e.isActive);
          return (
            <div className="flex flex-col gap-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <Stat label="Employees" value={active.length} hint={`${money(active.reduce((t, e) => t + e.salary, 0))} a month`} />
                <Stat label="Salaries not paid yet" value={money(d.runs.reduce((t, r) => t + r.unpaid, 0))} tone={d.runs.some((r) => r.unpaid > 0) ? "warn" : "good"} />
                <Stat label="Advances to take back" value={money(d.employees.reduce((t, e) => t + e.advance, 0))} />
              </div>
              <Panel title="Salary sheets" flush>
                {d.runs.length === 0 ? (
                  <p className="p-4 text-[13px] text-ink-faint">No salary sheet yet. Add the employees first.</p>
                ) : (
                  <LineTable head={["Sheet", "Month", "People", "To pay", "Not paid", "Status", ""]}>
                    {d.runs.flatMap((r) => [
                      <tr key={r.id} className={cn(r.cancelledAt && "text-ink-faint line-through")}>
                        <Td><button type="button" aria-expanded={openRun === r.id} onClick={() => setOpenRun(openRun === r.id ? null : r.id)} className="cursor-pointer font-mono text-xs font-semibold text-accent-strong hover:underline">{r.no}</button></Td>
                        <Td>{monthName(r.month)}{r.cancelReason && <span className="block text-xs text-ink-faint">Cancelled: {r.cancelReason}</span>}</Td>
                        <Td num>{r.items.length}</Td>
                        <Td num>{money(r.total)}</Td>
                        <Td num>{money(r.unpaid)}</Td>
                        <Td><Status status={r.cancelledAt ? "CANCELLED" : r.unpaid <= 0 && r.items.every((i) => i.paymentId || i.net === 0) ? "PAID" : r.unpaid < r.total ? "PARTIALLY_PAID" : "UNPAID"} /></Td>
                        <Td>
                          {!r.cancelledAt && (
                            <span className="flex gap-1.5">
                              {r.unpaid > 0 && <Button size="sm" onClick={() => setDialog({ pay: r })}>Pay</Button>}
                              {r.items.every((i) => !i.paymentId) && cancelButton(`sheets/${r.id}`, r.no, "The cost and what is owed are taken back.", "Cancel sheet")}
                            </span>
                          )}
                        </Td>
                      </tr>,
                      ...(openRun === r.id ? [<tr key={`${r.id}-items`}><Td colSpan={7} className="bg-control/40"><RunDetails run={r} cancel={cancelButton} /></Td></tr>] : []),
                    ])}
                  </LineTable>
                )}
              </Panel>
              <Panel title="Employees" flush>
                {d.employees.length === 0 ? (
                  <p className="p-4 text-[13px] text-ink-faint">Nobody yet.</p>
                ) : (
                  <LineTable head={["Name", "Company", "Since", "Monthly salary", "Advance left", ""]}>
                    {d.employees.map((e) => (
                      <tr key={e.id} className={cn(!e.isActive && "text-ink-faint")}>
                        <Td>{e.name}{!e.isActive && " (left)"}<span className="block text-xs text-ink-faint">{[e.designation, e.phone].filter(Boolean).join(" · ")}</span></Td>
                        <Td>{e.company?.name ?? "All companies"}</Td>
                        <Td>{date(e.joinedAt)}</Td>
                        <Td num>{money(e.salary)}</Td>
                        <Td num>{money(e.advance)}</Td>
                        <Td><Button size="sm" onClick={() => setDialog({ edit: e })}>Edit</Button></Td>
                      </tr>
                    ))}
                  </LineTable>
                )}
              </Panel>
              {d.advances.length > 0 && (
                <Panel title="Advances given" flush>
                  <LineTable head={["No.", "Date", "Employee", "From account", "Notes", "Amount", ""]}>
                    {d.advances.map((a) => (
                      <tr key={a.id} className={cn(a.cancelledAt && "text-ink-faint line-through")}>
                        <Td className="font-mono text-xs">{a.no}</Td>
                        <Td>{date(a.date)}</Td>
                        <Td>{a.employee.name}</Td>
                        <Td>{a.account.name} (−)</Td>
                        <Td className="text-ink-muted">{a.cancelReason ? `Cancelled: ${a.cancelReason}` : a.notes}</Td>
                        <Td num>{money(a.amount)}</Td>
                        <Td>{!a.cancelledAt && cancelButton(`advances/${a.id}`, a.no, "The money goes back to the account.")}</Td>
                      </tr>
                    ))}
                  </LineTable>
                </Panel>
              )}
              {dialog === "sheet" && <SheetDialog employees={active} runs={d.runs} onClose={close} />}
              {dialog === "advance" && <AdvanceDialog employees={active} onClose={close} />}
            </div>
          );
        }}
      </Loaded>
      {dialog === "employee" && <EmployeeDialog onClose={close} />}
      {dialog && typeof dialog === "object" && "edit" in dialog && <EmployeeDialog employee={dialog.edit} onClose={close} />}
      {dialog && typeof dialog === "object" && "pay" in dialog && <PayDialog run={dialog.pay} onClose={close} />}
      {dialog && typeof dialog === "object" && "cancel" in dialog && (
        <ReasonDialog title={`Cancel ${dialog.cancel.no}`} label={`Why is it cancelled? ${dialog.cancel.label}`} confirm={`Cancel ${dialog.cancel.no}`} onClose={(reason) => { setDialog(null); if (reason) void act("cancel", () => post(`/api/finance/payroll/${dialog.cancel.path}/cancel`, { reason }), "Cancelled").then(state.reload); }} />
      )}
    </PageContainer>
  );
}

function RunDetails({ run, cancel }: { run: Run; cancel: (path: string, no: string, label: string, text?: string) => React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <LineTable head={["Employee", "Salary", "Bonus", "Deduction", "Tax", "Advance", "Net", "Paid"]}>
        {run.items.map((i) => (
          <tr key={i.id}>
            <Td>{i.employee.name}</Td>
            {[i.salary, i.bonus, i.deduction, i.tax, i.advance].map((v, n) => <Td key={n} num className={v ? "" : "text-ink-faint"}>{money(v)}</Td>)}
            <Td num className="font-semibold">{money(i.net)}</Td>
            <Td>{run.payments.find((p) => p.id === i.paymentId)?.no ?? "—"}</Td>
          </tr>
        ))}
      </LineTable>
      {run.payments.map((p) => (
        <p key={p.id} className={cn("flex items-center gap-2 text-[13px]", p.cancelledAt && "text-ink-faint line-through")}>
          {p.no}: {money(p.amount)} from {p.account.name} on {date(p.date)}
          {!p.cancelledAt && cancel(`payments/${p.id}`, p.no, "The money goes back to the account and the salaries are owed again.", "Cancel payment")}
        </p>
      ))}
    </div>
  );
}

function EmployeeDialog({ employee: e, onClose }: { employee?: Employee; onClose: Close }) {
  const lookups = useLookups();
  const [f, setF] = useState({ name: e?.name ?? "", designation: e?.designation ?? "", phone: e?.phone ?? "", companyId: e?.companyId ?? "", joinedAt: toDateInput(e?.joinedAt), salary: e ? String(e.salary) : "", isActive: e?.isActive ?? true });
  return (
    <FormDialog title={e ? `Edit ${e.name}` : "New employee"} description={e ? "A new salary counts from the next salary sheet." : undefined} button="Save" onSave={() => (e ? put(`/api/finance/payroll/employees/${e.id}`, f) : post("/api/finance/payroll/employees", f))} onClose={onClose}>
      <TextField label="Name" required value={f.name} onChange={(x) => setF({ ...f, name: x.target.value })} />
      <TextField label="Monthly salary (BDT)" required {...POSITIVE} inputMode="decimal" value={f.salary} onChange={(x) => setF({ ...f, salary: x.target.value })} />
      <TextField label="Designation" value={f.designation} onChange={(x) => setF({ ...f, designation: x.target.value })} />
      <TextField label="Phone" value={f.phone} onChange={(x) => setF({ ...f, phone: x.target.value })} />
      <TextField label="Joined on" type="date" value={f.joinedAt} onChange={(x) => setF({ ...f, joinedAt: x.target.value })} />
      <CompanyChoice lookups={lookups} label="Works for" value={f.companyId} common="All companies together" hint="Whose orders carry the salary" onChange={(companyId) => setF({ ...f, companyId })} />
      {e && <CheckboxField label="Works here" hint="Off: no longer on new salary sheets" checked={f.isActive} onChange={(x) => setF({ ...f, isActive: x.target.checked })} />}
    </FormDialog>
  );
}

function AdvanceDialog({ employees, onClose }: { employees: Employee[]; onClose: Close }) {
  const lookups = useLookups();
  const [f, setF] = useState({ employeeId: "", amount: "", date: todayIso(), method: "CASH", accountId: "", notes: "" });
  return (
    <FormDialog title="Give a salary advance" description="It is no cost yet. It is taken back on a later salary sheet." button="Save advance" onSave={() => post("/api/finance/payroll/advances", { ...f, accountId: f.accountId || usualAccount(lookups, f.method) })} onClose={onClose}>
      <SearchSelectField label="Employee" required value={f.employeeId} options={[{ value: "", label: "Choose" }, ...options(employees)]} onChange={(e) => setF({ ...f, employeeId: e.target.value })} />
      <TextField label="Amount (BDT)" required {...POSITIVE} inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
      <TextField label="Date" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
      <MoneyFields direction="out" lookups={lookups} value={f} amount={f.amount} onChange={(v) => setF({ ...f, ...v })} />
      <TextField label="Notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
    </FormDialog>
  );
}

const COLUMNS = [["salary", "Salary"], ["bonus", "Bonus"], ["deduction", "Deduction"], ["tax", "Tax"], ["advance", "Advance back"]] as const;
type Row = Record<(typeof COLUMNS)[number][0], string> & { on: boolean };

function SheetDialog({ employees, runs, onClose }: { employees: Employee[]; runs: Run[]; onClose: Close }) {
  const [month, setMonth] = useState(addMonths(new Date(`${todayIso()}T00:00:00Z`), todayIso().slice(8) < "15" ? -1 : 0).toISOString().slice(0, 7));
  const [notes, setNotes] = useState("");
  const [typed, setTyped] = useState<Record<string, Partial<Row>>>({});
  // Someone who already has a salary for this month is left out.
  const done = new Set(runs.filter((r) => !r.cancelledAt && r.month.slice(0, 7) === month).flatMap((r) => r.items.map((i) => i.employeeId)));
  const people = employees.filter((e) => !done.has(e.id));
  const rowOf = (e: Employee): Row => ({ on: true, salary: String(e.salary), bonus: "", deduction: "", tax: "", advance: "", ...typed[e.id] });
  const n = (v: string) => Number(v) || 0;
  const netOf = (r: Row) => round2(n(r.salary) + n(r.bonus) - n(r.deduction) - n(r.tax) - n(r.advance));
  const chosen = people.filter((e) => rowOf(e).on);
  const set = (id: string, p: Partial<Row>) => setTyped((t) => ({ ...t, [id]: { ...t[id], ...p } }));
  return (
    <FormDialog
      title="Salary sheet"
      description="Net = salary + bonus − deduction − tax − advance taken back. The cost is booked on the last day of the month."
      button={`Save sheet · ${money(chosen.reduce((t, e) => t + netOf(rowOf(e)), 0))}`}
      size="2xl"
      disabled={chosen.length === 0}
      onSave={() => post("/api/finance/payroll/sheets", { month, notes, items: chosen.map((e) => { const r = rowOf(e); return { employeeId: e.id, ...Object.fromEntries(COLUMNS.map(([key]) => [key, n(r[key])])) }; }) })}
      onClose={onClose}
      below={
        people.length === 0 ? (
          <p className="text-[13px] text-ink-faint">{employees.length ? "Everyone already has a salary for this month." : "Add the employees first."}</p>
        ) : (
          <LineTable head={["", "Employee", ...COLUMNS.map(([, label]) => label), "Net"]}>
            {people.map((e) => {
              const r = rowOf(e);
              return (
                <tr key={e.id} className={cn(!r.on && "opacity-50")}>
                  <Td><Checkbox aria-label={`${e.name} is on this sheet`} checked={r.on} onChange={(x) => set(e.id, { on: x.target.checked })} /></Td>
                  <Td className="min-w-32">{e.name}{e.advance > 0 && <span className="block text-xs text-warning">Advance {money(e.advance)}</span>}</Td>
                  {COLUMNS.map(([key, label]) => (
                    <Td key={key}><input aria-label={`${label} of ${e.name}`} inputMode="decimal" disabled={!r.on} className="h-9 w-24 rounded border border-line-strong bg-surface px-2 text-right text-[13px] tabular-nums" value={r[key]} onChange={(x) => set(e.id, { [key]: plainNumber(x.target.value) })} /></Td>
                  ))}
                  <Td num className={cn("font-semibold", netOf(r) < 0 && "text-danger")}>{money(r.on ? netOf(r) : 0)}</Td>
                </tr>
              );
            })}
          </LineTable>
        )
      }
    >
      <TextField label="Month" type="month" required value={month} onChange={(e) => setMonth(e.target.value || month)} />
      <TextField label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
    </FormDialog>
  );
}

function PayDialog({ run, onClose }: { run: Run; onClose: Close }) {
  const lookups = useLookups();
  const waiting = run.items.filter((i) => !i.paymentId);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set(waiting.map((i) => i.id)));
  const [f, setF] = useState({ date: todayIso(), method: "BANK", accountId: "", reference: "" });
  const sum = round2(waiting.filter((i) => chosen.has(i.id)).reduce((t, i) => t + i.net, 0));
  return (
    <FormDialog
      title={`Pay salaries of ${monthName(run.month)}`}
      button={`Pay ${money(sum)}`}
      disabled={chosen.size === 0}
      onSave={() => post("/api/finance/payroll/payments", { ...f, runId: run.id, itemIds: [...chosen], accountId: f.accountId || usualAccount(lookups, f.method) })}
      onClose={onClose}
      below={
        <LineTable head={["", "Employee", "Net"]}>
          {waiting.map((i) => (
            <tr key={i.id}>
              <Td><Checkbox aria-label={`Pay ${i.employee.name}`} checked={chosen.has(i.id)} onChange={() => setChosen((c) => { const next = new Set(c); if (!next.delete(i.id)) next.add(i.id); return next; })} /></Td>
              <Td>{i.employee.name}</Td>
              <Td num>{money(i.net)}</Td>
            </tr>
          ))}
        </LineTable>
      }
    >
      <TextField label="Date" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
      <MoneyFields direction="out" lookups={lookups} value={f} amount={String(sum)} onChange={(v) => setF({ ...f, ...v })} />
      <TextField label="Reference" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />
    </FormDialog>
  );
}
