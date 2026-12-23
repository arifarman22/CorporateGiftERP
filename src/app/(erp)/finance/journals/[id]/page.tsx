"use client";

import { useParams } from "next/navigation";
import { date, Facts, humanize, LineTable, Loaded, money, Panel, Td, useApi } from "@/components/erp/kit";
import { PageContainer, PageHead } from "@/components/layout/page";
import { formatDateTime } from "@/lib/format";

interface Entry {
  id: string;
  no: string;
  date: string;
  memo: string | null;
  business: string | null;
  sourceType: string | null;
  sourceNo: string | null;
  createdAt: string;
  lines: { id: string; debit: number; credit: number; memo: string | null; business: string | null; partyType: string | null; account: { code: string; name: string } }[];
}

export default function JournalPage() {
  const { id } = useParams<{ id: string }>();
  const state = useApi<Entry>(`/api/finance/journals/${id}`, { live: false });
  return (
    <Loaded state={state}>
      {(e) => (
        <PageContainer>
          <PageHead title={e.no} subtitle={e.memo ?? undefined} />
          <div className="flex flex-col gap-4">
            <Panel>
              <Facts
                items={[
                  ["Date", date(e.date)],
                  ["Source", e.sourceType ? `${humanize(e.sourceType)} ${e.sourceNo ?? ""}` : null],
                  ["Profit centre", e.business ? humanize(e.business) : null],
                  ["Posted", formatDateTime(e.createdAt)],
                ]}
              />
            </Panel>
            <Panel title="Lines" flush>
              <LineTable
                head={["Account", "Note", "Debit", "Credit"]}
                foot={
                  <tr>
                    <Td colSpan={2}>Total</Td>
                    <Td num>{money(e.lines.reduce((t, l) => t + l.debit, 0))}</Td>
                    <Td num>{money(e.lines.reduce((t, l) => t + l.credit, 0))}</Td>
                  </tr>
                }
              >
                {e.lines.map((l) => (
                  <tr key={l.id}>
                    <Td><span className="font-mono text-xs">{l.account.code}</span> {l.account.name}</Td>
                    <Td className="text-ink-muted">{l.memo ?? ""}</Td>
                    <Td num>{l.debit ? money(l.debit) : ""}</Td>
                    <Td num>{l.credit ? money(l.credit) : ""}</Td>
                  </tr>
                ))}
              </LineTable>
            </Panel>
            <p className="text-xs text-ink-faint">Posted entries cannot be edited or deleted. Cancelling the source document posts a reversal.</p>
          </div>
        </PageContainer>
      )}
    </Loaded>
  );
}
