"use client";

import Link from "next/link";
import { useState } from "react";
import { date, del, LineTable, Loaded, money, Panel, post, Stat, Td, useAction, useApi } from "@/components/erp/kit";
import { accountLabel, useLookups } from "@/components/erp/lookups";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Checkbox, SelectField, TextField } from "@/components/ui/form-field";
import { EmptyState } from "@/components/ui/section";
import { useSession } from "@/lib/auth/session";
import { cn } from "@/lib/cn";
import { round2 } from "@/lib/money";
import { todayIso } from "@/lib/validation";

interface Statement {
  ticked: number;
  bookBalance: number;
  lines: { id: string; amount: number; entry: { id: string; no: string; date: string; memo: string | null; sourceNo: string | null } }[];
  history: { id: string; date: string; balance: number; createdName: string; lines: number }[];
}

export default function ReconciliationPage() {
  const lookups = useLookups();
  const [accountId, setAccountId] = useState("");
  const [to, setTo] = useState(todayIso());
  return (
    <PageContainer>
      <PageHead title="Bank statement check" subtitle="Tick every line that is on the bank statement. When the difference is 0 the statement is right; what stays unticked has not reached the bank yet. Tick a cancelled entry together with its reversal." />
      <div className="mb-3 flex flex-wrap items-end gap-3 rounded border border-line bg-surface p-3 shadow-xs">
        <SelectField label="Account" value={accountId} options={[{ value: "", label: "Choose an account" }, ...(lookups?.moneyAccounts ?? []).map((a) => ({ value: a.id, label: accountLabel(a) }))]} onChange={(e) => setAccountId(e.target.value)} className="w-80" />
        <TextField label="Statement up to" type="date" value={to} onChange={(e) => setTo(e.target.value || to)} className="w-40" />
      </div>
      {accountId ? <StatementCheck key={`${accountId}:${to}`} accountId={accountId} to={to} /> : <EmptyState title="Choose an account" subtitle="Then enter the closing balance of its statement." />}
    </PageContainer>
  );
}

function StatementCheck({ accountId, to }: { accountId: string; to: string }) {
  const { can } = useSession();
  const { pending, act } = useAction();
  // Not reloaded by itself: the ticks belong to the lines on the screen.
  const state = useApi<Statement>(`/api/finance/reconciliation?accountId=${accountId}&to=${to}`, { live: false });
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [balance, setBalance] = useState("");
  const [undoing, setUndoing] = useState<Statement["history"][number] | null>(null);
  const toggle = (id: string) => setTicked((t) => { const next = new Set(t); if (!next.delete(id)) next.add(id); return next; });
  const reload = () => { setTicked(new Set()); setBalance(""); state.reload(); };
  return (
    <Loaded state={state}>
      {(d) => {
        const found = round2(d.ticked + d.lines.filter((l) => ticked.has(l.id)).reduce((t, l) => t + l.amount, 0));
        const entered = balance.trim() !== "" && Number.isFinite(Number(balance));
        const difference = entered ? round2(Number(balance) - found) : null;
        const all = d.lines.length > 0 && ticked.size === d.lines.length;
        return (
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label={`In the books on ${date(to)}`} value={money(d.bookBalance)} />
              <Stat label="Checked + ticked" value={money(found)} hint={`${ticked.size} of ${d.lines.length} lines ticked`} />
              <div className="rounded border border-line bg-surface p-3.5 shadow-xs">
                <TextField label="Closing balance on the statement" inputMode="decimal" pattern="-?\d*\.?\d*" value={balance} onChange={(e) => setBalance(e.target.value)} />
              </div>
              <Stat label="Difference" value={difference === null ? "—" : money(difference)} tone={difference === null ? undefined : difference === 0 ? "good" : "bad"} hint={difference ? "Find a missing or wrong line. Bank charges are entered under Office Costs." : undefined} />
            </div>
            <Panel
              title="Not on a statement yet"
              flush
              actions={
                can("finance:create") && (
                  <Button variant="primary" loading={pending === "save"} disabled={difference !== 0} onClick={() => void act("save", () => post("/api/finance/reconciliation", { accountId, date: to, balance, lineIds: [...ticked] }), "Statement checked").then((saved) => saved && reload())}>
                    Statement is right
                  </Button>
                )
              }
            >
              {d.lines.length === 0 ? (
                <p className="p-4 text-[13px] text-ink-faint">Every line up to this date is on a checked statement.</p>
              ) : (
                <LineTable head={[<Checkbox key="all" aria-label="Tick all" checked={all} onChange={() => setTicked(all ? new Set() : new Set(d.lines.map((l) => l.id)))} />, "Date", "Document", "What", "In (+)", "Out (−)"]}>
                  {d.lines.map((l) => (
                    <tr key={l.id} className={cn(ticked.has(l.id) && "bg-accent-soft")}>
                      <Td><Checkbox aria-label={`Tick ${l.entry.sourceNo ?? l.entry.no}, ${money(l.amount)}`} checked={ticked.has(l.id)} onChange={() => toggle(l.id)} /></Td>
                      <Td className="whitespace-nowrap">{date(l.entry.date)}</Td>
                      <Td><Link href={`/finance/journals/${l.entry.id}`} className="font-mono text-xs text-accent-strong hover:underline">{l.entry.sourceNo ?? l.entry.no}</Link></Td>
                      <Td className="text-ink-muted">{l.entry.memo}</Td>
                      <Td num className="text-success">{l.amount > 0 ? money(l.amount) : ""}</Td>
                      <Td num className="text-danger">{l.amount < 0 ? money(-l.amount) : ""}</Td>
                    </tr>
                  ))}
                </LineTable>
              )}
            </Panel>
            {d.history.length > 0 && (
              <Panel title="Checked statements" flush>
                <LineTable head={["Up to", "Balance", "Lines", "Checked by", ""]}>
                  {d.history.map((h, i) => (
                    <tr key={h.id}>
                      <Td>{date(h.date)}</Td>
                      <Td num>{money(h.balance)}</Td>
                      <Td num>{h.lines}</Td>
                      <Td>{h.createdName}</Td>
                      <Td>{i === 0 && can("finance:approve") && <Button size="sm" onClick={() => setUndoing(h)}>Open again</Button>}</Td>
                    </tr>
                  ))}
                </LineTable>
              </Panel>
            )}
            <ConfirmDialog open={!!undoing} title="Open this statement again?" message={`The ${undoing?.lines ?? 0} lines of the statement of ${date(undoing?.date)} are unticked and have to be checked again.`} confirmLabel="Open again" busy={pending === "undo"} onConfirm={() => void act("undo", async () => { await del(`/api/finance/reconciliation/${undoing!.id}`); return true; }, "Statement opened").then(() => { setUndoing(null); reload(); })} onClose={() => setUndoing(null)} />
          </div>
        );
      }}
    </Loaded>
  );
}
