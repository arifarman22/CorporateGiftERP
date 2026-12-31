"use client";

import { Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { CompanyChoice } from "@/components/erp/company-field";
import { useLookups } from "@/components/erp/lookups";
import { date, humanize, LineTable, money, Panel, post, Td, useAction, useApi } from "@/components/erp/kit";
import { ReportPage } from "@/components/erp/report";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { SelectField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { useSession } from "@/lib/auth/session";
import { MONEY_FMT } from "@/lib/export";
import { formatDate } from "@/lib/format";
import { todayIso } from "@/lib/validation";

interface Entry {
  id: string;
  no: string;
  date: string;
  memo: string | null;
  sourceType: string | null;
  sourceNo: string | null;
  business: string | null;
  amount: number;
}

export default function JournalsPage() {
  const { can } = useSession();
  const [creating, setCreating] = useState(false);
  return (
    <ReportPage<Entry[], Entry>
      title="Journal entries"
      endpoint="/api/finance/journals"
      actions={(reload) =>
        can("finance:approve") && (
          <>
            <Button variant="primary" onClick={() => setCreating(true)}>
              <Plus aria-hidden="true" className="size-3.5" />
              Journal voucher
            </Button>
            {creating && <JournalDialog onClose={(saved) => { setCreating(false); if (saved) reload(); }} />}
          </>
        )
      }
      exportRows={(rows) => ({
        rows,
        columns: [
          { header: "Date", value: (e) => formatDate(e.date) },
          { header: "Entry", value: (e) => e.no },
          { header: "Source", value: (e) => `${e.sourceType ?? ""} ${e.sourceNo ?? ""}`.trim() },
          { header: "Narration", value: (e) => e.memo },
          { header: "Amount", value: (e) => e.amount, numFmt: MONEY_FMT },
        ],
      })}
    >
      {(rows) => (
        <Panel flush>
          <LineTable head={["Date", "Entry", "Source", "Narration", "Amount"]}>
            {rows.length === 0 ? (
              <tr><Td colSpan={5} className="text-ink-faint">No entries in this period.</Td></tr>
            ) : (
              rows.map((e) => (
                <tr key={e.id}>
                  <Td className="whitespace-nowrap">{date(e.date)}</Td>
                  <Td><Link href={`/finance/journals/${e.id}`} className="font-mono text-xs font-semibold text-accent-strong hover:underline">{e.no}</Link></Td>
                  <Td className="text-xs text-ink-muted">{e.sourceType ? `${humanize(e.sourceType)} ${e.sourceNo ?? ""}` : ""}</Td>
                  <Td className="text-ink-muted">{e.memo}</Td>
                  <Td num>{money(e.amount)}</Td>
                </tr>
              ))
            )}
          </LineTable>
        </Panel>
      )}
    </ReportPage>
  );
}

interface Account { id: string; code: string; name: string; isGroup: boolean; isActive: boolean }

/** Manual journal voucher (opening balances, corrections). Posted at once; corrections are new entries. */
function JournalDialog({ onClose }: { onClose: (saved: boolean) => void }) {
  const accounts = (useApi<Account[]>("/api/finance/accounts", { live: false }).data ?? []).filter((a) => !a.isGroup && a.isActive);
  const { pending, act } = useAction();
  const lookups = useLookups();
  const [f, setF] = useState({ date: todayIso(), memo: "", business: "CORPORATE_GIFTS", companyId: "" });
  const blank = { account: "", debit: "", credit: "", memo: "" };
  const [lines, setLines] = useState([{ ...blank }, { ...blank }]);
  const setLine = (i: number, p: Partial<typeof blank>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const dr = lines.reduce((t, l) => t + (Number(l.debit) || 0), 0);
  const cr = lines.reduce((t, l) => t + (Number(l.credit) || 0), 0);
  const balanced = dr > 0 && Math.abs(dr - cr) < 0.005;
  const cell = "h-9 w-full rounded border border-line-strong bg-surface px-2 text-[13px]";
  return (
    <Dialog
      open
      size="2xl"
      title="Journal voucher"
      description="Debits must equal credits. Posted entries are never edited; post a correcting entry instead."
      onClose={() => onClose(false)}
      onSubmit={async (e) => {
        e.preventDefault();
        if (await act("save", () => post("/api/finance/journals", { ...f, lines: lines.filter((l) => l.account) }), "Journal posted")) onClose(true);
      }}
      footer={
        <>
          <Button onClick={() => onClose(false)}>Cancel</Button>
          <Button type="submit" variant="primary" loading={pending === "save"} disabled={!balanced}>
            Post · {money(dr)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <FieldGrid className="lg:grid-cols-3">
          <TextField label="Date" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          <SelectField label="Business" required value={f.business} options={[{ value: "CORPORATE_GIFTS", label: "Corporate Gifts" }]} onChange={(e) => setF({ ...f, business: e.target.value })} />
          <CompanyChoice lookups={lookups} value={f.companyId} onChange={(companyId) => setF({ ...f, companyId })} />
          <TextField label="Narration" required value={f.memo} onChange={(e) => setF({ ...f, memo: e.target.value })} />
        </FieldGrid>
        <LineTable
          head={["Account *", "Debit", "Credit", "Line note", ""]}
          foot={
            <tr>
              <Td>Total</Td>
              <Td num>{money(dr)}</Td>
              <Td num>{money(cr)}</Td>
              <Td colSpan={2} className={balanced ? "text-success" : "text-danger"}>{balanced ? "Balanced" : dr + cr === 0 ? "Enter the debit and credit amounts" : `Difference ${money(dr - cr)}`}</Td>
            </tr>
          }
        >
          {lines.map((l, i) => (
            <tr key={i}>
              <Td className="min-w-56">
                <select aria-label={`Account of line ${i + 1}`} required={i < 2 || !!l.debit || !!l.credit} className={cell} value={l.account} onChange={(e) => setLine(i, { account: e.target.value })}>
                  <option value="">Choose an account</option>
                  {accounts.map((a) => <option key={a.id} value={a.code}>{a.code} {a.name}</option>)}
                </select>
              </Td>
              <Td className="w-32"><input aria-label={`Debit of line ${i + 1}`} inputMode="decimal" className={`${cell} text-right`} value={l.debit} onChange={(e) => setLine(i, { debit: e.target.value, credit: e.target.value ? "" : l.credit })} /></Td>
              <Td className="w-32"><input aria-label={`Credit of line ${i + 1}`} inputMode="decimal" className={`${cell} text-right`} value={l.credit} onChange={(e) => setLine(i, { credit: e.target.value, debit: e.target.value ? "" : l.debit })} /></Td>
              <Td><input aria-label={`Note of line ${i + 1}`} className={cell} value={l.memo} onChange={(e) => setLine(i, { memo: e.target.value })} /></Td>
              <Td>
                {lines.length > 2 && (
                  <Button variant="ghost" size="icon" aria-label={`Remove line ${i + 1}`} onClick={() => setLines(lines.filter((_, j) => j !== i))}>
                    <Trash2 className="size-3.5" />
                  </Button>
                )}
              </Td>
            </tr>
          ))}
        </LineTable>
        <Button className="self-start" onClick={() => setLines([...lines, { ...blank }])}>
          <Plus aria-hidden="true" className="size-3.5" />
          Add line
        </Button>
      </div>
    </Dialog>
  );
}
