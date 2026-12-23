"use client";

import { Fragment } from "react";
import { LineTable, money, Panel, Td } from "@/components/erp/kit";
import { ReportPage } from "@/components/erp/report";
import { MONEY_FMT } from "@/lib/export";

interface Line { id: string; code: string; name: string; amount: number }
interface Bs { assets: Line[]; liabilities: Line[]; equity: Line[]; totalAssets: number; totalLiabilities: number; totalEquity: number }
type Flat = { section: string; label: string; amount: number };

export default function BalanceSheetPage() {
  return (
    <ReportPage<Bs, Flat>
      title="Balance sheet"
      asOf
      endpoint="/api/finance/reports/balance-sheet"
      exportRows={(d) => ({
        rows: [
          ...d.assets.map((l) => ({ section: "Assets", label: `${l.code} ${l.name}`, amount: l.amount })),
          { section: "Assets", label: "Total assets", amount: d.totalAssets },
          ...d.liabilities.map((l) => ({ section: "Liabilities", label: `${l.code} ${l.name}`, amount: l.amount })),
          { section: "Liabilities", label: "Total liabilities", amount: d.totalLiabilities },
          ...d.equity.map((l) => ({ section: "Equity", label: `${l.code} ${l.name}`.trim(), amount: l.amount })),
          { section: "Equity", label: "Total equity", amount: d.totalEquity },
        ],
        columns: [{ header: "Section", value: (r) => r.section }, { header: "Account", value: (r) => r.label }, { header: "Amount", value: (r) => r.amount, numFmt: MONEY_FMT }],
      })}
    >
      {(d) => {
        const balanced = Math.abs(d.totalAssets - d.totalLiabilities - d.totalEquity) < 0.01;
        const section = (title: string, lines: Line[], total: number) => (
          <Fragment key={title}>
            <tr className="bg-control/60"><Td colSpan={2} className="font-semibold">{title}</Td></tr>
            {lines.map((l) => (
              <tr key={l.id}>
                <Td className="pl-6"><span className="font-mono text-xs text-ink-faint">{l.code}</span> {l.name}</Td>
                <Td num>{money(l.amount)}</Td>
              </tr>
            ))}
            <tr className="font-semibold"><Td>Total {title.toLowerCase()}</Td><Td num>{money(total)}</Td></tr>
          </Fragment>
        );
        return (
          <div className="flex flex-col gap-2">
            <Panel flush>
              <LineTable
                head={["Account", "Amount"]}
                foot={
                  <tr>
                    <Td>Liabilities + equity {balanced ? <span className="ml-2 text-xs font-normal text-success">Balances with assets</span> : <span className="ml-2 text-xs text-danger">Does not balance</span>}</Td>
                    <Td num>{money(d.totalLiabilities + d.totalEquity)}</Td>
                  </tr>
                }
              >
                {section("Assets", d.assets, d.totalAssets)}
                {section("Liabilities", d.liabilities, d.totalLiabilities)}
                {section("Equity", d.equity, d.totalEquity)}
              </LineTable>
            </Panel>
          </div>
        );
      }}
    </ReportPage>
  );
}
