"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { CompanyChoice } from "@/components/erp/company-field";
import { date, LineTable, Loaded, money, Panel, pct, post, Td, useAction, useApi } from "@/components/erp/kit";
import { useLookups, usualAccount } from "@/components/erp/lookups";
import { MoneyFields } from "@/components/erp/money-fields";
import { ProofFiles, uploadFiles } from "@/components/erp/proof-files";
import { ReasonDialog } from "@/components/erp/reason-dialog";
import { Attachments } from "@/components/erp/record-extras";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { SelectField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { useSession } from "@/lib/auth/session";
import { cn } from "@/lib/cn";
import { OFFICE_CATEGORIES } from "@/lib/cost-types";
import { POSITIVE } from "@/lib/form-check";
import { todayIso } from "@/lib/validation";

interface Expense {
  id: string;
  no: string;
  date: string;
  category: string;
  description: string | null;
  amount: number;
  reference: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  account: { name: string };
  company: { name: string } | null;
  files: number;
}
interface OfficeCosts {
  rows: Expense[];
  months: { month: string; cost: number; sales: number; pct: number | null; open: number }[];
  total: number;
  categories: string[];
}

const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

export default function OfficeExpensesPage() {
  const { can } = useSession();
  const state = useApi<OfficeCosts>("/api/finance/office-expenses");
  const { act } = useAction();
  const [dialog, setDialog] = useState<null | "new" | { cancel: Expense } | { files: Expense }>(null);
  return (
    <PageContainer>
      <PageHead
        title="Office costs"
        subtitle="Rent, bills and other running costs (salaries: Finance › Salaries). They belong to no single order, so each month's total is shared over the orders invoiced in that month."
        actions={
          can("finance:create") && (
            <Button variant="primary" onClick={() => setDialog("new")}>
              <Plus aria-hidden="true" className="size-3.5" />
              New office cost
            </Button>
          )
        }
      />
      <Loaded state={state}>
        {(d) => (
          <div className="flex flex-col gap-4">
            <Panel title="Effect on the goods, month by month" flush>
              {d.months.length === 0 ? (
                <p className="p-4 text-[13px] text-ink-faint">No office cost yet. Once rent or salary is entered, this shows how much of it every 100 taka of sales carries.</p>
              ) : (
                <LineTable head={["Month", "Office cost", "Sales invoiced", "Office cost per 100 taka of sales", "Not shared"]}>
                  {d.months.map((m) => (
                    <tr key={m.month}>
                      <Td>{monthName(m.month)}</Td>
                      <Td num>{money(m.cost)}</Td>
                      <Td num>{money(m.sales)}</Td>
                      <Td num className="font-semibold">{m.pct === null ? "—" : `${money(m.pct)} (${pct(m.pct)})`}</Td>
                      <Td num className={cn(m.open > 0 ? "text-warning" : "text-ink-faint")}>{m.open > 0 ? `${money(m.open)} (no sales)` : money(0)}</Td>
                    </tr>
                  ))}
                </LineTable>
              )}
            </Panel>
            <Panel title="Entries" flush>
              {d.rows.length === 0 ? (
                <p className="p-4 text-[13px] text-ink-faint">Nothing entered yet.</p>
              ) : (
                <LineTable head={["No.", "Date", "Type", "From account", "Proof", "Amount", ""]} foot={<tr><Td colSpan={5}>Total</Td><Td num>{money(d.total)}</Td><Td /></tr>}>
                  {d.rows.map((r) => (
                    <tr key={r.id} className={cn(r.cancelledAt && "text-ink-faint line-through")}>
                      <Td className="font-mono text-xs">{r.no}</Td>
                      <Td>{date(r.date)}</Td>
                      <Td>
                        {r.category}
                        <span className="block text-xs text-ink-faint">{[r.company?.name, r.description, r.reference, r.cancelReason && `Cancelled: ${r.cancelReason}`].filter(Boolean).join(" · ")}</span>
                      </Td>
                      <Td>{r.account.name} (−)</Td>
                      <Td>
                        <Button size="sm" variant="ghost" onClick={() => setDialog({ files: r })}>
                          {r.files ? `${r.files} file${r.files === 1 ? "" : "s"}` : "Attach"}
                        </Button>
                      </Td>
                      <Td num>{money(r.amount)}</Td>
                      <Td>
                        {!r.cancelledAt && can("finance:approve") && (
                          <Button size="sm" onClick={() => setDialog({ cancel: r })}>
                            Cancel entry
                          </Button>
                        )}
                      </Td>
                    </tr>
                  ))}
                </LineTable>
              )}
            </Panel>
            {dialog === "new" && <ExpenseDialog earlier={d.categories} onClose={(saved) => { setDialog(null); if (saved) state.reload(); }} />}
          </div>
        )}
      </Loaded>
      {dialog && dialog !== "new" && "cancel" in dialog && (
        <ReasonDialog title={`Cancel ${dialog.cancel.no}`} label="Why is it cancelled? The money goes back to the account." confirm="Cancel entry" onClose={(reason) => { setDialog(null); if (reason) void act("cancel", () => post(`/api/finance/office-expenses/${dialog.cancel.id}/cancel`, { reason }), "Entry cancelled").then(state.reload); }} />
      )}
      {dialog && dialog !== "new" && "files" in dialog && (
        <Dialog open title={`${dialog.files.no} · ${dialog.files.category}`} onClose={() => { setDialog(null); state.reload(); }}>
          <Attachments entityType="OFFICE_EXPENSE" entityId={dialog.files.id} title="Proof copies" />
        </Dialog>
      )}
    </PageContainer>
  );
}

const OWN = "own";

function ExpenseDialog({ earlier, onClose }: { earlier: string[]; onClose: (saved: boolean) => void }) {
  const lookups = useLookups();
  const { pending, act } = useAction();
  const [f, setF] = useState({ category: "Office rent", own: "", date: todayIso(), amount: "", method: "BANK", accountId: "", companyId: "", description: "", reference: "" });
  const [files, setFiles] = useState<File[]>([]);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const types = [...new Set([...OFFICE_CATEGORIES, ...earlier])];
  return (
    <Dialog
      open
      size="lg"
      title="New office cost"
      onClose={() => onClose(false)}
      onSubmit={async () => {
        const body = { ...f, category: f.category === OWN ? f.own : f.category, accountId: f.accountId || usualAccount(lookups, f.method) };
        const saved = await act("save", () => post<{ id: string; no: string }>("/api/finance/office-expenses", body));
        if (!saved) return;
        await act("save", () => uploadFiles("OFFICE_EXPENSE", saved.id, files), `${saved.no} saved`);
        onClose(true);
      }}
      footer={
        <>
          <Button onClick={() => onClose(false)}>Cancel</Button>
          <Button type="submit" variant="primary" loading={pending === "save"}>
            Save office cost
          </Button>
        </>
      }
    >
      <FieldGrid>
        <SelectField label="Type" required value={f.category} options={[...types.map((t) => ({ value: t, label: t })), { value: OWN, label: "+ Write my own…" }]} onChange={(e) => set({ category: e.target.value })} />
        {f.category === OWN && <TextField label="Name of the cost" required maxLength={60} value={f.own} onChange={(e) => set({ own: e.target.value })} />}
        <TextField label="Date" type="date" required value={f.date} onChange={(e) => set({ date: e.target.value })} hint="Decides the month it is shared in" />
        <TextField label="Amount (BDT)" required {...POSITIVE} inputMode="decimal" value={f.amount} onChange={(e) => set({ amount: e.target.value })} />
        <MoneyFields direction="out" lookups={lookups} value={f} amount={f.amount} onChange={set} />
        <CompanyChoice lookups={lookups} label="Cost of" value={f.companyId} common="All companies together" hint="Shared over the sales of the chosen company, or of all" onChange={(companyId) => set({ companyId })} />
        <TextField label="Description" value={f.description} onChange={(e) => set({ description: e.target.value })} placeholder="e.g. December rent" />
        <TextField label="Reference" value={f.reference} onChange={(e) => set({ reference: e.target.value })} />
        <ProofFiles hint="Bill, signed salary sheet." onChange={setFiles} />
      </FieldGrid>
    </Dialog>
  );
}
