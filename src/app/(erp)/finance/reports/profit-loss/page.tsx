"use client";

import { Fragment } from "react";
import { humanize, LineTable, money, Panel, Td } from "@/components/erp/kit";
import { ReportPage } from "@/components/erp/report";
import { MONEY_FMT } from "@/lib/export";

interface Row { id: string; code: string; name: string; type: string; byBusiness: Record<string, number>; total: number }
interface Pl { columns: string[]; income: Row[]; expense: Row[]; totals: Record<string, { income: number; expense: number; net: number }> }
type Flat = { label: string; values: Record<string, number>; total: number };

export default function ProfitLossPage() {
  return (
    <ReportPage<Pl, Flat>
      title="Profit and loss"
      byCompany="common"
      subtitle="By profit centre. Net profit before overhead allocation between businesses."
      endpoint="/api/finance/reports/profit-loss"
      exportRows={(d) => ({
        rows: [
          ...d.income.map((r) => ({ label: `${r.code} ${r.name}`, values: r.byBusiness, total: r.total })),
          { label: "Total income", values: Object.fromEntries(d.columns.map((c) => [c, d.totals[c].income])), total: d.totals.TOTAL.income },
          ...d.expense.map((r) => ({ label: `${r.code} ${r.name}`, values: r.byBusiness, total: r.total })),
          { label: "Total expenses", values: Object.fromEntries(d.columns.map((c) => [c, d.totals[c].expense])), total: d.totals.TOTAL.expense },
          { label: "Net profit", values: Object.fromEntries(d.columns.map((c) => [c, d.totals[c].net])), total: d.totals.TOTAL.net },
        ],
        columns: [{ header: "Account", value: (r) => r.label }, ...d.columns.map((c) => ({ header: humanize(c), value: (r: Flat) => r.values[c] ?? 0, numFmt: MONEY_FMT })), { header: "Total", value: (r) => r.total, numFmt: MONEY_FMT }],
      })}
    >
      {(d) => {
        const multi = d.columns.length > 1;
        const head = ["Account", ...(multi ? d.columns.map(humanize) : []), "Amount"];
        const values = (v: Record<string, number>, total: number) => (
          <>
            {multi && d.columns.map((c) => <Td key={c} num>{money(v[c] ?? 0)}</Td>)}
            <Td num>{money(total)}</Td>
          </>
        );
        const section = (title: string, rows: Row[], key: "income" | "expense") => (
          <Fragment key={key}>
            <tr className="bg-control/60"><Td colSpan={head.length} className="font-semibold">{title}</Td></tr>
            {rows.map((r) => (
              <tr key={r.id}>
                <Td className="pl-6"><span className="font-mono text-xs text-ink-faint">{r.code}</span> {r.name}</Td>
                {values(r.byBusiness, r.total)}
              </tr>
            ))}
            <tr className="font-semibold">
              <Td>Total {title.toLowerCase()}</Td>
              {values(Object.fromEntries(d.columns.map((c) => [c, d.totals[c][key]])), d.totals.TOTAL[key])}
            </tr>
          </Fragment>
        );
        return (
          <Panel flush>
            <LineTable
              head={head}
              foot={
                <tr className={d.totals.TOTAL.net < 0 ? "text-danger" : "text-success"}>
                  <Td>Net profit</Td>
                  {values(Object.fromEntries(d.columns.map((c) => [c, d.totals[c].net])), d.totals.TOTAL.net)}
                </tr>
              }
            >
              {section("Income", d.income, "income")}
              {section("Expenses", d.expense, "expense")}
            </LineTable>
          </Panel>
        );
      }}
    </ReportPage>
  );
}
