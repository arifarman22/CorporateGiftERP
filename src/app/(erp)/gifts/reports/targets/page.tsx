"use client";

import { CircleCheck, CircleX, TriangleAlert, Target as TargetIcon } from "lucide-react";
import { useState } from "react";
import { Bar, LineTable, Loaded, money, Panel, put, Td, useAction, useApi } from "@/components/erp/kit";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { SelectField, TextField } from "@/components/ui/form-field";
import { useSession } from "@/lib/auth/session";
import { cn } from "@/lib/cn";
import { NUMBER } from "@/lib/form-check";
import { todayIso } from "@/lib/validation";

interface Target {
  orderValue: number;
  profit: number;
}
interface Data {
  targets: { default: Target; months: Record<string, Target> };
  months: { month: string; orders: number; orderValue: number; profit: number; target: Target; own: boolean }[];
  condition: { score: number | null; level: "GOOD" | "AVERAGE" | "BAD" | null; metrics: { name: string; score: number; reason: string; advice: string }[] };
}

const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

const LEVELS = {
  GOOD: { label: "Good", icon: CircleCheck, tone: "text-success", box: "border-success/40 bg-success/10" },
  AVERAGE: { label: "Average", icon: TriangleAlert, tone: "text-warning", box: "border-warning/40 bg-warning/10" },
  BAD: { label: "Bad", icon: CircleX, tone: "text-danger", box: "border-danger/40 bg-danger/10" },
};

function Condition({ condition: c }: { condition: Data["condition"] }) {
  if (!c.level) return <Panel title="Business condition today"><p className="text-[13px] text-ink-muted">There are no figures to judge yet. Set a target, or record orders and payments.</p></Panel>;
  const level = LEVELS[c.level];
  const Icon = level.icon;
  return (
    <section aria-label="Business condition today" className="rounded border border-line bg-surface shadow-xs">
      <div className={cn("flex flex-wrap items-center gap-3 rounded-t border-b px-4 py-3", level.box)}>
        <Icon aria-hidden="true" className={cn("size-7", level.tone)} />
        <div className="flex-1">
          <h2 className="text-[13px] text-ink-muted">Business condition today</h2>
          <p className={cn("text-xl font-bold", level.tone)}>{level.label}</p>
        </div>
        <p className="text-sm text-ink-muted"><span className="text-xl font-bold text-ink tabular-nums">{c.score}</span> of 100</p>
      </div>
      <LineTable head={["Point", "Score", "Why", "What to do"]}>
        {c.metrics.map((m) => (
          <tr key={m.name}>
            <Td className="font-medium whitespace-nowrap">{m.name}</Td>
            <Td><Bar value={m.score} label={`${m.name}: ${m.score} of 100`} /></Td>
            <Td className="min-w-52">{m.reason}</Td>
            <Td className="min-w-52 text-ink-muted">{m.score < 70 ? m.advice : "Nothing to do."}</Td>
          </tr>
        ))}
      </LineTable>
      <p className="border-t border-line px-4 py-2.5 text-xs text-ink-faint">The condition is the average of these points: 70 and above is good, 45 and above is average. Points without figures are left out.</p>
    </section>
  );
}

function Reached({ value, target }: { value: number; target: number }) {
  const reached = target > 0 ? Math.round((value / target) * 100) : 0;
  return (
    <>
      <Td num>{money(value)}</Td>
      <Td num className="text-ink-muted">{target > 0 ? money(target) : "—"}</Td>
      <Td>{target > 0 ? <><Bar value={reached} label={`${reached}% of the target`} />{reached > 100 && <span className="block text-right text-xs font-medium text-success">{reached}% of target</span>}</> : <span className="text-ink-faint">No target</span>}</Td>
    </>
  );
}

export default function TargetsPage() {
  const { can } = useSession();
  const state = useApi<Data>("/api/gifts/targets");
  const [editing, setEditing] = useState(false);
  return (
    <PageContainer>
      <PageHead
        title="Targets and Business Condition"
        subtitle="Monthly goals for order value and profit, and how the business stands."
        actions={
          can("gifts:approve") && (
            <Button variant="primary" disabled={!state.data} onClick={() => setEditing(true)}>
              <TargetIcon aria-hidden="true" />
              Set target
            </Button>
          )
        }
      />
      <Loaded state={state}>
        {(d) => (
          <div className="flex flex-col gap-4">
            <Condition condition={d.condition} />
            <Panel title="Last 6 months" flush>
              <LineTable head={["Month", "Orders", "Order value", "Target", "Reached", "Expected profit", "Target", "Reached"]}>
                {d.months.map((m, i) => (
                  <tr key={m.month}>
                    <Td className="whitespace-nowrap">
                      {monthName(m.month)}
                      <span className="block text-xs text-ink-faint">{[i === 0 && "so far", m.own && "own target"].filter(Boolean).join(", ")}</span>
                    </Td>
                    <Td num>{m.orders}</Td>
                    <Reached value={m.orderValue} target={m.target.orderValue} />
                    <Reached value={m.profit} target={m.target.profit} />
                  </tr>
                ))}
              </LineTable>
            </Panel>
            <p className="text-xs text-ink-faint">Orders dated in the month, before VAT. Profit is as quoted, because the real cost is known only after delivery; see Order Profitability for that.</p>
          </div>
        )}
      </Loaded>
      {editing && state.data && <TargetDialog targets={state.data.targets} onClose={(saved) => { setEditing(false); if (saved) state.reload(); }} />}
    </PageContainer>
  );
}

function TargetDialog({ targets, onClose }: { targets: Data["targets"]; onClose: (saved?: boolean) => void }) {
  const { pending, act } = useAction();
  const [scope, setScope] = useState("default");
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const text = (t: Target) => ({ orderValue: String(t.orderValue || ""), profit: String(t.profit || "") });
  const [f, setF] = useState(text(targets.default));
  const own = scope === "month" && !!targets.months[month];
  /** Shows what is saved for the choice, so nothing is overwritten unseen. */
  const pick = (nextScope: string, nextMonth: string) => {
    setScope(nextScope);
    setMonth(nextMonth);
    setF(text((nextScope === "month" && targets.months[nextMonth]) || targets.default));
  };
  const save = async (body: object, message: string) => {
    if (await act("save", () => put("/api/gifts/targets", body), message)) onClose(true);
  };
  return (
    <Dialog
      open
      title="Set target"
      onClose={() => onClose()}
      onSubmit={(e) => {
        e.preventDefault();
        void save({ month: scope === "month" ? month : null, orderValue: Number(f.orderValue || 0), profit: Number(f.profit || 0) }, "Target saved");
      }}
      footer={
        <>
          {own && <Button disabled={pending === "save"} onClick={() => void save({ month, remove: true }, "This month uses the usual target again")} className="mr-auto">Use the usual target</Button>}
          <Button onClick={() => onClose()}>Cancel</Button>
          <Button type="submit" variant="primary" loading={pending === "save"}>Save</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <SelectField label="Target for" required value={scope} options={[{ value: "default", label: "Every month (usual target)" }, { value: "month", label: "One month only" }]} onChange={(e) => pick(e.target.value, month)} />
        {scope === "month" && <TextField label="Month" type="month" required value={month} onChange={(e) => pick("month", e.target.value)} />}
        <TextField label="Order value (BDT)" {...NUMBER} inputMode="decimal" value={f.orderValue} onChange={(e) => setF({ ...f, orderValue: e.target.value })} hint="Before VAT. Empty = no target" />
        <TextField label="Expected profit (BDT)" {...NUMBER} inputMode="decimal" value={f.profit} onChange={(e) => setF({ ...f, profit: e.target.value })} hint="Empty = no target" />
      </div>
    </Dialog>
  );
}
