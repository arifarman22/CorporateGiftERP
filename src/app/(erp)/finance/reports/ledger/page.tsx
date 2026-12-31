"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { date, humanize, LineTable, money, Panel, Td, useApi } from "@/components/erp/kit";
import { options, useLookups } from "@/components/erp/lookups";
import { ReportPage } from "@/components/erp/report";
import { SearchSelectField } from "@/components/ui/form-field";
import { EmptyState } from "@/components/ui/section";
import { MONEY_FMT } from "@/lib/export";
import { formatDate } from "@/lib/format";

interface Line { id: string; debit: number; credit: number; memo: string | null; balance: number; entry: { id: string; no: string; date: string; memo: string | null; sourceType: string | null; sourceNo: string | null } }
interface Ledger { account: { code: string; name: string }; opening: number; lines: Line[]; closing: number }
interface Account { id: string; code: string; name: string; isGroup: boolean }

const PARTY_ACCOUNTS: Record<string, "customers" | "suppliers"> = { "1200": "customers", "2300": "customers", "1410": "customers", "1420": "customers", "2100": "suppliers" };

export default function LedgerPage() {
  const params = useSearchParams();
  const lookups = useLookups();
  const accounts = (useApi<Account[]>("/api/finance/accounts", { live: false }).data ?? []).filter((a) => !a.isGroup);
  const [accountId, setAccountId] = useState(params.get("accountId") ?? "");
  const [partyId, setPartyId] = useState("");
  const code = accounts.find((a) => a.id === accountId)?.code ?? "";
  const parties = PARTY_ACCOUNTS[code];
  const filters = (
    <>
      <SearchSelectField label="Account" value={accountId} options={[{ value: "", label: "Choose an account" }, ...accounts.map((a) => ({ value: a.id, label: `${a.code} ${a.name}` }))]} onChange={(e) => { setAccountId(e.target.value); setPartyId(""); }} className="w-72" />
      {parties && <SearchSelectField label={parties === "customers" ? "Customer" : "Supplier"} value={partyId} options={[{ value: "", label: "All" }, ...options(lookups?.[parties])]} onChange={(e) => setPartyId(e.target.value)} className="w-64" />}
    </>
  );
  if (!accountId) {
    return (
      <ReportPage<null> title="Account ledger" endpoint="/api/lookups" extraFilters={filters}>
        {() => <EmptyState title="Choose an account" subtitle="Every posting to it in the period, with a running balance." />}
      </ReportPage>
    );
  }
  return (
    <ReportPage<Ledger, Line>
      title="Account ledger"
      byCompany="common"
      endpoint="/api/finance/reports/ledger"
      extraQuery={`&accountId=${accountId}${partyId ? `&partyId=${partyId}` : ""}`}
      extraFilters={filters}
      exportRows={(d) => ({
        rows: d.lines,
        columns: [
          { header: "Date", value: (l) => formatDate(l.entry.date) },
          { header: "Entry", value: (l) => l.entry.no },
          { header: "Source", value: (l) => `${l.entry.sourceType ?? ""} ${l.entry.sourceNo ?? ""}`.trim() },
          { header: "Narration", value: (l) => l.memo ?? l.entry.memo },
          { header: "Debit", value: (l) => l.debit || null, numFmt: MONEY_FMT },
          { header: "Credit", value: (l) => l.credit || null, numFmt: MONEY_FMT },
          { header: "Balance", value: (l) => l.balance, numFmt: MONEY_FMT },
        ],
      })}
    >
      {(d) => (
        <Panel title={`${d.account.code} ${d.account.name}`} flush>
          <LineTable head={["Date", "Entry", "Source", "Narration", "Debit", "Credit", "Balance"]} foot={<tr><Td colSpan={6}>Closing balance</Td><Td num>{money(d.closing)}</Td></tr>}>
            <tr className="font-semibold"><Td colSpan={6}>Opening balance</Td><Td num>{money(d.opening)}</Td></tr>
            {d.lines.map((l) => (
              <tr key={l.id}>
                <Td className="whitespace-nowrap">{date(l.entry.date)}</Td>
                <Td><Link href={`/finance/journals/${l.entry.id}`} className="font-mono text-xs text-accent-strong hover:underline">{l.entry.no}</Link></Td>
                <Td className="text-xs text-ink-muted">{l.entry.sourceType ? `${humanize(l.entry.sourceType)} ${l.entry.sourceNo ?? ""}` : ""}</Td>
                <Td className="text-ink-muted">{l.memo ?? l.entry.memo}</Td>
                <Td num>{l.debit ? money(l.debit) : ""}</Td>
                <Td num>{l.credit ? money(l.credit) : ""}</Td>
                <Td num>{money(l.balance)}</Td>
              </tr>
            ))}
          </LineTable>
        </Panel>
      )}
    </ReportPage>
  );
}
