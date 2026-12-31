"use client";

import { LineTable, money, Panel, Td } from "@/components/erp/kit";
import { ReportPage } from "@/components/erp/report";
import { MONEY_FMT } from "@/lib/export";

interface Cf { opening: number; rows: { label: string; amount: number }[]; net: number; closing: number }

export default function CashFlowPage() {
  return (
    <ReportPage<Cf, { label: string; amount: number }>
      title="Cash flow"
      byCompany="common"
      subtitle="Money in and out of cash, bank and mobile banking, by kind of document."
      endpoint="/api/finance/reports/cash-flow"
      exportRows={(d) => ({
        rows: [{ label: "Opening balance", amount: d.opening }, ...d.rows, { label: "Net change", amount: d.net }, { label: "Closing balance", amount: d.closing }],
        columns: [{ header: "Line", value: (r) => r.label }, { header: "Amount", value: (r) => r.amount, numFmt: MONEY_FMT }],
      })}
    >
      {(d) => (
        <Panel flush>
          <LineTable head={["", "Amount"]} foot={<tr><Td>Closing balance</Td><Td num>{money(d.closing)}</Td></tr>}>
            <tr className="font-semibold"><Td>Opening balance</Td><Td num>{money(d.opening)}</Td></tr>
            {d.rows.map((r) => (
              <tr key={r.label}>
                <Td className="pl-6">{r.label}</Td>
                <Td num className={r.amount < 0 ? "text-danger" : "text-success"}>{money(r.amount)}</Td>
              </tr>
            ))}
            <tr className="font-semibold"><Td>Net change</Td><Td num>{money(d.net)}</Td></tr>
          </LineTable>
        </Panel>
      )}
    </ReportPage>
  );
}
