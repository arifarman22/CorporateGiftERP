"use client";

import Link from "next/link";
import { useState } from "react";
import { date, LineTable, Loaded, money, Panel, Stat, Td, useApi } from "@/components/erp/kit";
import { options, useLookups } from "@/components/erp/lookups";
import { PageContainer, PageHead } from "@/components/layout/page";
import { SearchSelectField, SelectField } from "@/components/ui/form-field";
import { useSession } from "@/lib/auth/session";
import { cn } from "@/lib/cn";

interface Reminder {
  id: string;
  kind: "INQUIRY" | "QUOTATION" | "ORDER" | "INVOICE" | "BILL";
  recordId: string;
  no: string;
  customer: string;
  owner: string | null;
  dueDate: string | null;
  daysLate: number | null;
  amount?: number;
  note?: string | null;
}
type Kind = "deliveries" | "bills" | "payments" | "followUps" | "quotations";

const SECTIONS: { id: Kind; title: string; empty: string; amount?: string }[] = [
  { id: "deliveries", title: "Due for delivery", empty: "No deliveries due." },
  { id: "bills", title: "Bills to submit", empty: "No bills to submit.", amount: "Amount" },
  { id: "payments", title: "Customer payments due and overdue", empty: "No customer payments due.", amount: "Outstanding" },
  { id: "followUps", title: "Follow-ups", empty: "No follow-ups due." },
  { id: "quotations", title: "Quotations to give", empty: "No quotations due." },
];
const PATHS = { INQUIRY: "/gifts/inquiries", QUOTATION: "/gifts/quotations", ORDER: "/gifts/orders", INVOICE: "/gifts/invoices", BILL: "/gifts/bills" };

function timing(days: number | null) {
  if (days === null) return "No date set";
  if (days === 0) return "Today";
  const n = Math.abs(days);
  return days > 0 ? `${n} day${n === 1 ? "" : "s"} late` : `in ${n} day${n === 1 ? "" : "s"}`;
}

export default function RemindersPage() {
  const { can } = useSession();
  const lookups = useLookups();
  const [f, setF] = useState({ days: "7", customerId: "", ownerId: "" });
  const state = useApi<Record<Kind, Reminder[]>>(`/api/gifts/reminders?days=${f.days}&customerId=${f.customerId}&ownerId=${f.ownerId}`);

  return (
    <PageContainer>
      <PageHead title="Reminders" subtitle="What is due soon, and everything already late." />
      <div className="mb-4 flex flex-wrap items-end gap-3 rounded border border-line bg-surface p-3 shadow-xs">
        <SelectField label="Look ahead" value={f.days} options={[["0", "Today"], ["7", "7 days"], ["15", "15 days"], ["30", "30 days"]].map(([value, label]) => ({ value, label }))} onChange={(e) => setF({ ...f, days: e.target.value })} className="w-32" />
        <SearchSelectField label="Customer" value={f.customerId} options={[{ value: "", label: "All customers" }, ...options(lookups?.customers)]} onChange={(e) => setF({ ...f, customerId: e.target.value })} className="w-56" />
        <SearchSelectField label="Employee" value={f.ownerId} options={[{ value: "", label: "Everyone" }, ...options(lookups?.users)]} onChange={(e) => setF({ ...f, ownerId: e.target.value })} className="w-48" />
      </div>
      <Loaded state={state}>
        {(d) => (
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {SECTIONS.map((s) => {
                const late = d[s.id].filter((r) => (r.daysLate ?? 0) > 0).length;
                return <Stat key={s.id} label={s.title} value={d[s.id].length} tone={late ? "bad" : undefined} hint={late ? `${late} late` : "None late"} />;
              })}
            </div>
            {SECTIONS.map((s) => (
              <Panel key={s.id} title={s.title} flush>
                {d[s.id].length === 0 ? (
                  <p className="p-4 text-[13px] text-ink-faint">{s.empty}</p>
                ) : (
                  <LineTable head={["Record", "Customer", "Employee", "Date", "", ...(s.amount ? [s.amount] : []), "Note"]}>
                    {d[s.id].map((r) => (
                      <tr key={r.id}>
                        <Td className="font-mono text-xs font-semibold">
                          {(r.kind === "INVOICE" || r.kind === "BILL") && !can("finance:view") ? r.no : <Link href={`${PATHS[r.kind]}/${r.recordId}`} className="text-accent-strong hover:underline">{r.no}</Link>}
                        </Td>
                        <Td>{r.customer}</Td>
                        <Td>{r.owner ?? "—"}</Td>
                        <Td>{r.dueDate ? date(r.dueDate) : "—"}</Td>
                        <Td className={cn("whitespace-nowrap", (r.daysLate ?? 0) > 0 ? "font-semibold text-danger" : r.daysLate === 0 ? "font-medium text-warning" : "text-ink-muted")}>{timing(r.daysLate)}</Td>
                        {s.amount && <Td num>{money(r.amount)}</Td>}
                        <Td className="max-w-80 text-ink-muted">{r.note}</Td>
                      </tr>
                    ))}
                  </LineTable>
                )}
              </Panel>
            ))}
          </div>
        )}
      </Loaded>
    </PageContainer>
  );
}
