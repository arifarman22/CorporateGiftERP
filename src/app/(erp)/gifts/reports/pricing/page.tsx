"use client";

import Link from "next/link";
import { useState } from "react";
import { date, LineTable, money, Panel, pct, qty, Status, Td } from "@/components/erp/kit";
import { options, useLookups } from "@/components/erp/lookups";
import { ReportPage } from "@/components/erp/report";
import { SearchSelectField } from "@/components/ui/form-field";
import { MONEY_FMT, QTY_FMT } from "@/lib/export";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/cn";

interface Row {
  id: string;
  description: string;
  qty: number;
  unitCost: number;
  unitPrice: number;
  marginPct: number;
  markupPct: number;
  quotation: { id: string; no: string; revision: number; date: string; status: string; customer: { id: string; name: string } };
}

/** Pricing history: what was quoted to whom, at what cost and margin. */
export default function PricingReportPage() {
  const lookups = useLookups();
  const [customerId, setCustomerId] = useState("");
  return (
    <ReportPage<Row[], Row>
      title="Pricing history"
      endpoint="/api/gifts/reports/pricing"
      extraQuery={customerId ? `&customerId=${customerId}` : ""}
      extraFilters={<SearchSelectField label="Customer" value={customerId} options={[{ value: "", label: "All customers" }, ...options(lookups?.customers)]} onChange={(e) => setCustomerId(e.target.value)} className="w-64" />}
      exportRows={(rows) => ({
        rows,
        columns: [
          { header: "Date", value: (r) => formatDate(r.quotation.date) },
          { header: "Quotation", value: (r) => `${r.quotation.no} rev ${r.quotation.revision}` },
          { header: "Status", value: (r) => r.quotation.status },
          { header: "Customer", value: (r) => r.quotation.customer.name },
          { header: "Item", value: (r) => r.description },
          { header: "Qty", value: (r) => r.qty, numFmt: QTY_FMT },
          { header: "Unit cost", value: (r) => r.unitCost, numFmt: MONEY_FMT },
          { header: "Unit price", value: (r) => r.unitPrice, numFmt: MONEY_FMT },
          { header: "Margin %", value: (r) => r.marginPct },
          { header: "Markup %", value: (r) => r.markupPct },
        ],
      })}
    >
      {(rows) => (
        <Panel flush>
          <LineTable head={["Date", "Quotation", "Customer", "Item", "Qty", "Unit cost", "Unit price", "Margin", "Markup"]}>
            {rows.length === 0 ? (
              <tr>
                <Td colSpan={9} className="text-ink-faint">No quoted lines in this period.</Td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id}>
                  <Td className="whitespace-nowrap">{date(r.quotation.date)}</Td>
                  <Td>
                    <Link href={`/gifts/quotations/${r.quotation.id}`} className="font-mono text-xs text-accent-strong hover:underline">
                      {r.quotation.no} r{r.quotation.revision}
                    </Link>{" "}
                    <Status status={r.quotation.status} />
                  </Td>
                  <Td>{r.quotation.customer.name}</Td>
                  <Td>{r.description}</Td>
                  <Td num>{qty(r.qty)}</Td>
                  <Td num>{money(r.unitCost)}</Td>
                  <Td num>{money(r.unitPrice)}</Td>
                  <Td num className={cn(r.marginPct < 0 && "text-danger")}>{pct(r.marginPct)}</Td>
                  <Td num>{pct(r.markupPct)}</Td>
                </tr>
              ))
            )}
          </LineTable>
        </Panel>
      )}
    </ReportPage>
  );
}
