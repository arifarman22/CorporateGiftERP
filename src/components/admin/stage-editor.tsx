"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { LineTable, Td } from "@/components/erp/kit";
import { options, useLookups } from "@/components/erp/lookups";
import { Button } from "@/components/ui/button";
import { SearchSelect } from "@/components/ui/search-select";
import type { ApprovalStage } from "@/lib/approval-levels";
import { NUMBER } from "@/lib/form-check";
import { can, ROLE_LABELS, type RoleName } from "@/lib/permissions";

/** A stage while it is edited; "who" is "role:…" or "user:…". */
export interface StageRow {
  key: number;
  name: string;
  who: string;
  always: boolean;
  limit: string;
}
let nextKey = 1;

export const rowsOf = (stages: ApprovalStage[]): StageRow[] =>
  stages.map((s) => ({ key: nextKey++, name: s.name ?? "", who: s.userId ? `user:${s.userId}` : `role:${s.role}`, always: s.limit === null, limit: s.limit === null ? "" : String(s.limit) }));

export const stagesOf = (rows: StageRow[]) =>
  rows.map((r) => {
    const [kind, id] = r.who.split(":");
    return { name: r.name, role: kind === "role" ? id : null, userId: kind === "user" ? id : null, limit: r.always ? null : r.limit };
  });

const TEXT = {
  quotation: { view: "gifts:view", always: "Every quotation", limited: "Only below margin %", limit: "Margin %", none: "No stages: every quotation is approved as soon as it is submitted." },
  purchase: { view: "purchase:view", always: "Every purchase order", limited: "Only above amount (BDT)", limit: "Amount (BDT)", none: "No stages: purchase orders are placed without approval (those made automatically still need the release)." },
  payment: { view: "finance:view", always: "Every change", limited: "Only above amount (BDT)", limit: "Amount (BDT)", none: "No stages: a changed payment or receipt counts at once." },
} as const;

/** The approval stages of a document in their order: add, remove, move, who signs and when. */
export function StageEditor({ kind, rows, onChange }: { kind: keyof typeof TEXT; rows: StageRow[]; onChange: (rows: StageRow[]) => void }) {
  const lookups = useLookups();
  const text = TEXT[kind];
  const roles = (Object.keys(ROLE_LABELS) as RoleName[]).filter((r) => can(r, text.view));
  const approvers = [
    { value: "", label: "Choose who approves" },
    ...roles.map((r) => ({ value: `role:${r}`, label: `${ROLE_LABELS[r]} (role)` })),
    ...options(lookups?.users).map((u) => ({ value: `user:${u.value}`, label: `${u.label} (person)` })),
  ];
  const set = (i: number, p: Partial<StageRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const move = (i: number, by: number) => {
    const next = [...rows];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    onChange(next);
  };
  const cell = "h-9 w-full rounded border border-line-strong bg-surface px-2 text-[13px]";
  return (
    <>
      {rows.length === 0 ? (
        <p className="p-4 text-[13px] text-ink-muted">{text.none}</p>
      ) : (
        <LineTable head={["Stage", "Name", "Who approves *", "When", ""]}>
          {rows.map((r, i) => (
            <tr key={r.key}>
              <Td className="w-16 font-semibold">{i + 1}</Td>
              <Td className="min-w-44">
                <input aria-label={`Name of stage ${i + 1}`} className={cell} maxLength={60} placeholder="Optional, e.g. Price check" value={r.name} onChange={(e) => set(i, { name: e.target.value })} />
              </Td>
              <Td className="min-w-56">
                <SearchSelect aria-label={`Approver of stage ${i + 1}`} required value={r.who} options={approvers} onChange={(e) => set(i, { who: e.target.value })} />
              </Td>
              <Td className="min-w-80">
                <span className="flex gap-2">
                  <select aria-label={`When stage ${i + 1} applies`} className={cell} value={r.always ? "always" : "limit"} onChange={(e) => set(i, { always: e.target.value === "always" })}>
                    <option value="always">{text.always}</option>
                    <option value="limit">{text.limited}</option>
                  </select>
                  {!r.always && <input aria-label={`${text.limit} of stage ${i + 1}`} required {...NUMBER} inputMode="decimal" className={`${cell} max-w-28 text-right`} value={r.limit} onChange={(e) => set(i, { limit: e.target.value })} />}
                </span>
              </Td>
              <Td className="w-32">
                <span className="flex justify-end">
                  <Button variant="ghost" size="icon" aria-label={`Move stage ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                    <ArrowUp className="size-3.5" />
                  </Button>
                  <Button variant="ghost" size="icon" aria-label={`Move stage ${i + 1} down`} disabled={i === rows.length - 1} onClick={() => move(i, 1)}>
                    <ArrowDown className="size-3.5" />
                  </Button>
                  <Button variant="ghost" size="icon" aria-label={`Remove stage ${i + 1}`} onClick={() => onChange(rows.filter((_, j) => j !== i))}>
                    <Trash2 className="size-3.5" />
                  </Button>
                </span>
              </Td>
            </tr>
          ))}
        </LineTable>
      )}
      <div className="border-t border-line p-3">
        <Button size="sm" disabled={rows.length >= 10} onClick={() => onChange([...rows, { key: nextKey++, name: "", who: "", always: true, limit: "" }])}>
          <Plus aria-hidden="true" className="size-3.5" />
          Add stage
        </Button>
      </div>
    </>
  );
}
