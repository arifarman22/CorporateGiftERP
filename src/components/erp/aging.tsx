"use client";

import { useState } from "react";
import { SelectField } from "@/components/ui/form-field";
import { useLookups } from "./lookups";
import { LineTable, money, Panel, Td } from "./kit";
import { ReportPage } from "./report";
import { MONEY_FMT } from "@/lib/export";

interface Row { id: string; name: string; buckets: number[]; total: number; advance?: number }
interface Aging { buckets: string[]; rows: Row[] }

/** Receivable / payable aging by party (blueprint §07 finance aging). */
export function AgingReport({ title, endpoint, party }: { title: string; endpoint: string; party: "Customer" | "Supplier" }) {
  const lookups = useLookups();
  const [companyId, setCompanyId] = useState("");
  return (
    <ReportPage<Aging, Row>
      extraQuery={companyId && `&companyId=${companyId}`}
      extraFilters={party === "Customer" && <SelectField label="Our company" value={companyId} options={[{ value: "", label: "All companies" }, ...(lookups?.companies ?? []).map((c) => ({ value: c.id, label: c.name }))]} onChange={(e) => setCompanyId(e.target.value)} className="w-52" />}
      title={title}
      asOf
      endpoint={endpoint}
      exportRows={(d) => ({
        rows: d.rows,
        columns: [
          { header: party, value: (r) => r.name },
          ...d.buckets.map((b, i) => ({ header: b, value: (r: Row) => r.buckets[i], numFmt: MONEY_FMT })),
          { header: "Total", value: (r) => r.total, numFmt: MONEY_FMT },
          ...(party === "Customer" ? [{ header: "Advance held", value: (r: Row) => r.advance ?? 0, numFmt: MONEY_FMT }] : []),
        ],
      })}
    >
      {(d) => {
        const col = (i: number) => d.rows.reduce((t, r) => t + r.buckets[i], 0);
        return (
          <Panel flush>
            <LineTable
              head={[party, ...d.buckets, "Total", ...(party === "Customer" ? ["Advance held"] : [])]}
              foot={
                <tr>
                  <Td>Total</Td>
                  {d.buckets.map((b, i) => <Td key={b} num>{money(col(i))}</Td>)}
                  <Td num>{money(d.rows.reduce((t, r) => t + r.total, 0))}</Td>
                  {party === "Customer" && <Td num>{money(d.rows.reduce((t, r) => t + (r.advance ?? 0), 0))}</Td>}
                </tr>
              }
            >
              {d.rows.length === 0 ? (
                <tr><Td colSpan={d.buckets.length + 3} className="text-ink-faint">Nothing outstanding.</Td></tr>
              ) : (
                d.rows.map((r) => (
                  <tr key={r.id}>
                    <Td>{r.name}</Td>
                    {r.buckets.map((v, i) => <Td key={i} num className={i >= 2 && v > 0 ? "font-semibold text-danger" : v === 0 ? "text-ink-faint" : ""}>{money(v)}</Td>)}
                    <Td num className="font-semibold">{money(r.total)}</Td>
                    {party === "Customer" && <Td num>{money(r.advance ?? 0)}</Td>}
                  </tr>
                ))
              )}
            </LineTable>
          </Panel>
        );
      }}
    </ReportPage>
  );
}
