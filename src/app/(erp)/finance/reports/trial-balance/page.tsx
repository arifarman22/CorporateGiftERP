"use client";

import Link from "next/link";
import { LineTable, money, Panel, Td } from "@/components/erp/kit";
import { ReportPage } from "@/components/erp/report";
import { MONEY_FMT } from "@/lib/export";

interface Row { id: string; code: string; name: string; type: string; opening: number; debit: number; credit: number; closing: number }

export default function TrialBalancePage() {
  return (
    <ReportPage<Row[], Row>
      title="Trial balance"
      byCompany="common"
      endpoint="/api/finance/reports/trial-balance"
      exportRows={(rows) => ({
        rows,
        columns: [
          { header: "Code", value: (r) => r.code },
          { header: "Account", value: (r) => r.name },
          { header: "Opening", value: (r) => r.opening, numFmt: MONEY_FMT },
          { header: "Debit", value: (r) => r.debit, numFmt: MONEY_FMT },
          { header: "Credit", value: (r) => r.credit, numFmt: MONEY_FMT },
          { header: "Closing Dr", value: (r) => (r.closing > 0 ? r.closing : null), numFmt: MONEY_FMT },
          { header: "Closing Cr", value: (r) => (r.closing < 0 ? -r.closing : null), numFmt: MONEY_FMT },
        ],
      })}
    >
      {(rows) => {
        const shown = rows.filter((r) => r.opening || r.debit || r.credit || r.closing);
        const sum = (f: (r: Row) => number) => shown.reduce((t, r) => t + f(r), 0);
        const dr = sum((r) => Math.max(r.closing, 0));
        const cr = sum((r) => Math.max(-r.closing, 0));
        return (
          <Panel flush>
            <LineTable
              head={["Code", "Account", "Opening", "Debit", "Credit", "Closing Dr", "Closing Cr"]}
              foot={
                <tr>
                  <Td colSpan={2}>Total {Math.abs(dr - cr) < 0.01 ? <span className="ml-2 text-xs font-normal text-success">Balanced</span> : <span className="ml-2 text-xs text-danger">Out by {money(dr - cr)}</span>}</Td>
                  <Td num>{money(sum((r) => r.opening))}</Td>
                  <Td num>{money(sum((r) => r.debit))}</Td>
                  <Td num>{money(sum((r) => r.credit))}</Td>
                  <Td num>{money(dr)}</Td>
                  <Td num>{money(cr)}</Td>
                </tr>
              }
            >
              {shown.map((r) => (
                <tr key={r.id}>
                  <Td className="font-mono text-xs">{r.code}</Td>
                  <Td><Link href={`/finance/reports/ledger?accountId=${r.id}`} className="hover:text-accent-strong hover:underline">{r.name}</Link></Td>
                  <Td num>{money(r.opening)}</Td>
                  <Td num>{money(r.debit)}</Td>
                  <Td num>{money(r.credit)}</Td>
                  <Td num>{r.closing > 0 ? money(r.closing) : ""}</Td>
                  <Td num>{r.closing < 0 ? money(-r.closing) : ""}</Td>
                </tr>
              ))}
            </LineTable>
          </Panel>
        );
      }}
    </ReportPage>
  );
}
