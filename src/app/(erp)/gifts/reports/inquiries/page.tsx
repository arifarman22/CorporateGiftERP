"use client";

import Link from "next/link";
import { useState } from "react";
import { Bar, date, humanize, LineTable, money, Panel, Stat, Td } from "@/components/erp/kit";
import { options, useLookups } from "@/components/erp/lookups";
import { ReportPage } from "@/components/erp/report";
import { SearchSelectField } from "@/components/ui/form-field";
import { MONEY_FMT, type ExportColumn } from "@/lib/export";
import { formatDate } from "@/lib/format";
import { todayIso } from "@/lib/validation";

interface Sums {
  received: number;
  pending: number;
  quoted: number;
  won: number;
  lost: number;
  winRate: number | null;
  quotedValue: number;
  orderValue: number;
}
type Group = Sums & { id: string; name: string };
interface Row {
  id: string;
  no: string;
  date: string;
  dueDate: string | null;
  followUpDate: string | null;
  status: string;
  lostReason: string | null;
  ownerName: string | null;
  customer: { name: string };
  quotedValue: number | null;
  orderValue: number | null;
}
interface Data {
  totals: Sums;
  employees: Group[];
  customers: Group[];
  reasons: { name: string; count: number; pct: number; value: number; action: string; inquiries: { id: string; no: string; customer: string; reason: string | null }[] }[];
  rows: Row[];
}

const COLUMNS: ExportColumn<Row>[] = [
  { header: "Inquiry", value: (r) => r.no },
  { header: "Date", value: (r) => formatDate(r.date) },
  { header: "Customer", value: (r) => r.customer.name },
  { header: "Employee", value: (r) => r.ownerName },
  { header: "Status", value: (r) => humanize(r.status) },
  { header: "Quotation Submission Due", value: (r) => (r.dueDate ? formatDate(r.dueDate) : "") },
  { header: "Follow-up", value: (r) => (r.followUpDate ? formatDate(r.followUpDate) : "") },
  { header: "Quoted value", value: (r) => r.quotedValue, numFmt: MONEY_FMT },
  { header: "Order value", value: (r) => r.orderValue, numFmt: MONEY_FMT },
  { header: "Lost reason", value: (r) => r.lostReason },
];

const rate = (v: number | null) => (v === null ? "—" : `${v}%`);
const LINK = "rounded-sm text-accent-strong hover:underline focus-visible:outline-2 dark:text-accent";

function GroupTable({ title, first, rows }: { title: string; first: string; rows: Group[] }) {
  return (
    <Panel title={title} flush>
      <LineTable head={[first, "Received", "Not quoted", "Quoted", "Won", "Lost", "Win rate", "Quoted value", "Order value"]}>
        {rows.length === 0 ? (
          <tr>
            <Td colSpan={9} className="text-ink-faint">No inquiries in this period.</Td>
          </tr>
        ) : (
          rows.map((r) => (
            <tr key={r.id}>
              <Td>{r.name}</Td>
              <Td num>{r.received}</Td>
              <Td num className={r.pending ? "text-warning" : ""}>{r.pending}</Td>
              <Td num>{r.quoted}</Td>
              <Td num className={r.won ? "text-success" : ""}>{r.won}</Td>
              <Td num className={r.lost ? "text-danger" : ""}>{r.lost}</Td>
              <Td num>{rate(r.winRate)}</Td>
              <Td num>{money(r.quotedValue)}</Td>
              <Td num>{money(r.orderValue)}</Td>
            </tr>
          ))
        )}
      </LineTable>
    </Panel>
  );
}

export default function InquiryResultsPage() {
  const lookups = useLookups();
  const [who, setWho] = useState({ customerId: "", ownerId: "" });
  const today = todayIso();
  const daysLate = (d: string) => Math.round((Date.parse(today) - Date.parse(d.slice(0, 10))) / 86_400_000);

  return (
    <ReportPage<Data, Row>
      title="Inquiry Results"
      endpoint="/api/gifts/reports/inquiries"
      extraQuery={`&customerId=${who.customerId}&ownerId=${who.ownerId}`}
      extraFilters={
        <>
          <SearchSelectField label="Customer" value={who.customerId} options={[{ value: "", label: "All customers" }, ...options(lookups?.customers)]} onChange={(e) => setWho({ ...who, customerId: e.target.value })} className="w-56" />
          <SearchSelectField label="Employee" value={who.ownerId} options={[{ value: "", label: "Everyone" }, ...options(lookups?.users)]} onChange={(e) => setWho({ ...who, ownerId: e.target.value })} className="w-48" />
        </>
      }
      exportRows={(d) => ({ rows: d.rows, columns: COLUMNS })}
    >
      {({ totals: t, ...d }) => {
        const late = d.rows
          .filter((r) => r.followUpDate && ["NEW", "SOURCING", "QUOTED"].includes(r.status) && daysLate(r.followUpDate) > 0)
          .sort((a, b) => a.followUpDate!.localeCompare(b.followUpDate!));
        return (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Received" value={t.received} />
              <Stat label="Not quoted yet" value={t.pending} tone={t.pending ? "warn" : undefined} />
              <Stat label="Quoted" value={t.quoted} hint="Waiting for the customer" />
              <Stat label="Win rate" value={rate(t.winRate)} hint="Won out of won and lost" />
              <Stat label="Won" value={t.won} tone={t.won ? "good" : undefined} />
              <Stat label="Lost" value={t.lost} tone={t.lost ? "bad" : undefined} />
              <Stat label="Quoted value" value={money(t.quotedValue)} hint="Last price given, before VAT" />
              <Stat label="Order value" value={money(t.orderValue)} hint="Before VAT" />
            </div>

            {late.length > 0 && (
              <Panel title={`Follow-ups missed (${late.length})`} flush>
                <LineTable head={["Inquiry", "Customer", "Employee", "Follow-up date", "Days late"]}>
                  {late.map((r) => (
                    <tr key={r.id}>
                      <Td><Link href={`/gifts/inquiries/${r.id}`} className={LINK}>{r.no}</Link></Td>
                      <Td>{r.customer.name}</Td>
                      <Td>{r.ownerName ?? "—"}</Td>
                      <Td>{date(r.followUpDate)}</Td>
                      <Td num className="font-semibold text-danger">{daysLate(r.followUpDate!)}</Td>
                    </tr>
                  ))}
                </LineTable>
              </Panel>
            )}

            <GroupTable title="By employee" first="Employee" rows={d.employees} />
            <GroupTable title="By customer" first="Customer" rows={d.customers} />

            <Panel title="Why inquiries were lost" flush>
              <LineTable head={["Reason", "Inquiries", "Share", "Quoted value", "What to do"]}>
                {d.reasons.length === 0 ? (
                  <tr>
                    <Td colSpan={5} className="text-ink-faint">Nothing was lost in this period.</Td>
                  </tr>
                ) : (
                  d.reasons.map((r) => (
                    <tr key={r.name}>
                      <Td>
                        <details>
                          <summary className="cursor-pointer font-medium focus-visible:outline-2">{r.name}</summary>
                          <ul className="mt-1.5 flex flex-col gap-1 text-xs text-ink-muted">
                            {r.inquiries.map((i) => (
                              <li key={i.id}>
                                <Link href={`/gifts/inquiries/${i.id}`} className={LINK}>{i.no}</Link> {i.customer}
                                {i.reason && i.reason !== r.name && <span className="block">{i.reason}</span>}
                              </li>
                            ))}
                          </ul>
                        </details>
                      </Td>
                      <Td num>{r.count}</Td>
                      <Td><Bar value={r.pct} label={`${r.name}: ${r.pct}% of lost inquiries`} /></Td>
                      <Td num>{money(r.value)}</Td>
                      <Td className="min-w-64 text-ink-muted">{r.action}</Td>
                    </tr>
                  ))
                )}
              </LineTable>
            </Panel>
          </div>
        );
      }}
    </ReportPage>
  );
}
