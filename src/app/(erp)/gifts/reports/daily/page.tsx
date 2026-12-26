"use client";

import { ChevronLeft, ChevronRight, Copy, FileSpreadsheet, Printer } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { humanize, LineTable, Loaded, money, Panel, Stat, Status, Td, useAction, useApi } from "@/components/erp/kit";
import { options, useLookups } from "@/components/erp/lookups";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { SearchSelectField, TextField } from "@/components/ui/form-field";
import { exportExcel, MONEY_FMT } from "@/lib/export";
import { formatDate } from "@/lib/format";
import { todayIso } from "@/lib/validation";

interface Daily {
  day: string;
  totals: { received: number; answered: number; pending: number; sent: number; value: number; answeredPct: number | null };
  employees: { id: string; name: string; received: number; pending: number; sent: number; value: number }[];
  received: { id: string; no: string; customer: string; owner: string | null; status: string; dueDate: string | null; value: number | null }[];
  quotations: { id: string; no: string; revision: number; value: number; customer: { name: string }; inquiry: { no: string; date: string; ownerName: string | null } }[];
}

const move = (day: string, by: number) => new Date(Date.parse(day) + by * 86_400_000).toISOString().slice(0, 10);
const LINK = "rounded-sm text-accent-strong hover:underline focus-visible:outline-2 dark:text-accent";

/** The day in plain text, for WhatsApp or email. */
function asText({ day, totals: t, employees, received }: Daily) {
  const waiting = received.filter((r) => r.status === "NEW" || r.status === "SOURCING");
  return [
    `Quotation report, ${formatDate(day)}`,
    `Inquiries received: ${t.received}`,
    `Of these quoted: ${t.answered}${t.answeredPct === null ? "" : ` (${t.answeredPct}%)`}, not quoted yet: ${t.pending}`,
    `Quotations sent: ${t.sent}, worth ${money(t.value)}`,
    ...(employees.length ? ["", "By employee", ...employees.map((e) => `- ${e.name}: received ${e.received}, not quoted ${e.pending}, sent ${e.sent}`)] : []),
    ...(waiting.length ? ["", "Not quoted yet", ...waiting.map((r) => `- ${r.no} ${r.customer}${r.dueDate ? `, due ${formatDate(r.dueDate)}` : ""}`)] : []),
  ].join("\n");
}

type Line = { kind: string; no: string; customer: string; owner: string | null; status: string; value: number | null };

export default function DailyReportPage() {
  const lookups = useLookups();
  const today = todayIso();
  const [day, setDay] = useState(today);
  const [ownerId, setOwnerId] = useState("");
  const state = useApi<Daily>(`/api/gifts/reports/daily?day=${day}&ownerId=${ownerId}`);
  const { pending, act } = useAction();
  const d = state.data;

  const excel = (r: Daily) =>
    exportExcel<Line>(
      `quotation-report-${r.day}`,
      "Daily quotation report",
      [
        { header: "Type", value: (l) => l.kind },
        { header: "No.", value: (l) => l.no },
        { header: "Customer", value: (l) => l.customer },
        { header: "Employee", value: (l) => l.owner },
        { header: "Status", value: (l) => l.status },
        { header: "Value before VAT", value: (l) => l.value, numFmt: MONEY_FMT },
      ],
      [
        ...r.received.map((x) => ({ kind: "Inquiry received", no: x.no, customer: x.customer, owner: x.owner, status: humanize(x.status), value: x.value })),
        ...r.quotations.map((q) => ({ kind: "Quotation sent", no: `${q.no} rev ${q.revision}`, customer: q.customer.name, owner: q.inquiry.ownerName, status: "Sent", value: q.value })),
      ],
      formatDate(r.day),
    );

  return (
    <PageContainer>
      <PageHead
        title="Daily Quotation Report"
        subtitle={formatDate(day)}
        actions={
          <>
            <Button disabled={!d} loading={pending === "copy"} onClick={() => d && void act("copy", () => navigator.clipboard.writeText(asText(d)), "Report copied")}>
              <Copy aria-hidden="true" />
              Copy as text
            </Button>
            <Button disabled={!d} loading={pending === "xlsx"} onClick={() => d && void act("xlsx", () => excel(d))}>
              <FileSpreadsheet aria-hidden="true" />
              Excel
            </Button>
            <Button onClick={() => window.print()}>
              <Printer aria-hidden="true" />
              PDF
            </Button>
          </>
        }
      />
      <div className="mb-3 flex flex-wrap items-end gap-3 rounded border border-line bg-surface p-3 shadow-xs print:hidden">
        <div className="flex items-end gap-1.5">
          <Button aria-label="Day before" title="Day before" className="w-9 px-0 max-sm:w-10" onClick={() => setDay(move(day, -1))}>
            <ChevronLeft aria-hidden="true" />
          </Button>
          <TextField label="Day" type="date" max={today} value={day} onChange={(e) => e.target.value && setDay(e.target.value)} className="w-40" />
          <Button aria-label="Next day" title="Next day" className="w-9 px-0 max-sm:w-10" disabled={day >= today} onClick={() => setDay(move(day, 1))}>
            <ChevronRight aria-hidden="true" />
          </Button>
          <Button disabled={day === today} onClick={() => setDay(today)}>Today</Button>
        </div>
        <SearchSelectField label="Employee" value={ownerId} options={[{ value: "", label: "Everyone" }, ...options(lookups?.users)]} onChange={(e) => setOwnerId(e.target.value)} className="w-48" />
      </div>
      <Loaded state={state}>
        {({ totals: t, employees, received, quotations }) => (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Inquiries received" value={t.received} />
              <Stat label="Of these quoted" value={t.answered} hint={t.answeredPct === null ? undefined : `${t.answeredPct}% of the day's inquiries`} />
              <Stat label="Not quoted yet" value={t.pending} tone={t.pending ? "warn" : undefined} />
              <Stat label="Quotations sent" value={t.sent} hint={`${money(t.value)}, earlier inquiries included`} />
            </div>
            <Panel title="By employee" flush>
              <LineTable head={["Employee", "Received", "Not quoted", "Quotations sent", "Value sent"]}>
                {employees.length === 0 ? (
                  <tr>
                    <Td colSpan={5} className="text-ink-faint">Nothing was received or sent on this day.</Td>
                  </tr>
                ) : (
                  employees.map((e) => (
                    <tr key={e.id}>
                      <Td>{e.name}</Td>
                      <Td num>{e.received}</Td>
                      <Td num className={e.pending ? "text-warning" : ""}>{e.pending}</Td>
                      <Td num>{e.sent}</Td>
                      <Td num>{money(e.value)}</Td>
                    </tr>
                  ))
                )}
              </LineTable>
            </Panel>
            {received.length > 0 && (
              <Panel title="Inquiries received" flush>
                <LineTable head={["Inquiry", "Customer", "Employee", "Quotation Submission Due", "Status", "Quoted value"]}>
                  {received.map((r) => (
                    <tr key={r.id}>
                      <Td><Link href={`/gifts/inquiries/${r.id}`} className={LINK}>{r.no}</Link></Td>
                      <Td>{r.customer}</Td>
                      <Td>{r.owner ?? "—"}</Td>
                      <Td>{r.dueDate ? formatDate(r.dueDate) : "—"}</Td>
                      <Td><Status status={r.status} /></Td>
                      <Td num>{r.value === null ? "—" : money(r.value)}</Td>
                    </tr>
                  ))}
                </LineTable>
              </Panel>
            )}
            {quotations.length > 0 && (
              <Panel title="Quotations sent" flush>
                <LineTable head={["Quotation", "Customer", "Employee", "Inquiry", "Value"]}>
                  {quotations.map((q) => (
                    <tr key={q.id}>
                      <Td><Link href={`/gifts/quotations/${q.id}`} className={LINK}>{q.no} rev {q.revision}</Link></Td>
                      <Td>{q.customer.name}</Td>
                      <Td>{q.inquiry.ownerName ?? "—"}</Td>
                      <Td>{q.inquiry.no}, {formatDate(q.inquiry.date)}</Td>
                      <Td num>{money(q.value)}</Td>
                    </tr>
                  ))}
                </LineTable>
              </Panel>
            )}
          </div>
        )}
      </Loaded>
    </PageContainer>
  );
}
