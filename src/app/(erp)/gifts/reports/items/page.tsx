"use client";

import Link from "next/link";
import { useState } from "react";
import { date, LineTable, money, Panel, pct, Profit, qty, Td } from "@/components/erp/kit";
import { options, useLookups } from "@/components/erp/lookups";
import { ReportPage } from "@/components/erp/report";
import { SearchSelectField, SelectField } from "@/components/ui/form-field";
import { MONEY_FMT, QTY_FMT, type ExportColumn } from "@/lib/export";
import { formatDate } from "@/lib/format";
import { marginOf } from "@/lib/money";

interface Best {
  productId: string;
  product: { name: string; sku: string; unit: string };
  orders: number;
  qty: number;
  orderValue: number;
  revenue: number;
  cost: number;
  profit: number;
}
interface Lost {
  id: string;
  description: string;
  qty: number;
  quotedPrice: number | null;
  quotedValue: number | null;
  reason: string | null;
  inquiry: { id: string; no: string; date: string; owner: string | null };
  customer: { id: string; name: string };
}
interface Data {
  best: Best[];
  lost: Lost[];
}
type View = "best" | "lost";

const RANKS = { profit: "Profit", orderValue: "Order value", qty: "Quantity" } as const;
type Rank = keyof typeof RANKS;

const BEST_COLUMNS: ExportColumn<Best>[] = [
  { header: "Item", value: (r) => r.product.name },
  { header: "SKU", value: (r) => r.product.sku },
  { header: "Orders", value: (r) => r.orders },
  { header: "Quantity", value: (r) => r.qty, numFmt: QTY_FMT },
  { header: "Order value", value: (r) => r.orderValue, numFmt: MONEY_FMT },
  { header: "Invoiced", value: (r) => r.revenue, numFmt: MONEY_FMT },
  { header: "Cost", value: (r) => r.cost, numFmt: MONEY_FMT },
  { header: "Profit / loss", value: (r) => r.profit, numFmt: MONEY_FMT },
];
const LOST_COLUMNS: ExportColumn<Lost>[] = [
  { header: "Item", value: (r) => r.description },
  { header: "Inquiry", value: (r) => r.inquiry.no },
  { header: "Date", value: (r) => formatDate(r.inquiry.date) },
  { header: "Customer", value: (r) => r.customer.name },
  { header: "Employee", value: (r) => r.inquiry.owner },
  { header: "Quantity", value: (r) => r.qty, numFmt: QTY_FMT },
  { header: "Quoted price", value: (r) => r.quotedPrice, numFmt: MONEY_FMT },
  { header: "Quoted value", value: (r) => r.quotedValue, numFmt: MONEY_FMT },
  { header: "Reason", value: (r) => r.reason },
];

/** Lost inquiries per reason, most frequent first. The same words count as one reason. */
function byReason(rows: Lost[]) {
  const map = new Map<string, { reason: string; inquiries: Set<string>; value: number }>();
  for (const r of rows) {
    const reason = r.reason ?? "No reason given";
    const row = map.get(reason.toLowerCase()) ?? { reason, inquiries: new Set<string>(), value: 0 };
    row.inquiries.add(r.inquiry.id);
    row.value += r.quotedValue ?? 0;
    map.set(reason.toLowerCase(), row);
  }
  return [...map.values()].sort((a, b) => b.inquiries.size - a.inquiries.size || b.value - a.value);
}

export default function ItemReportPage() {
  const lookups = useLookups();
  const [view, setView] = useState<View>("best");
  const [rank, setRank] = useState<Rank>("profit");
  const [who, setWho] = useState({ customerId: "", ownerId: "" });
  const ranked = (rows: Best[]) => [...rows].sort((a, b) => b[rank] - a[rank]);

  return (
    <ReportPage<Data, Best | Lost>
      title={view === "best" ? "Best items" : "Lost items"}
      endpoint="/api/gifts/reports/items"
      extraQuery={`&customerId=${who.customerId}&ownerId=${who.ownerId}`}
      extraFilters={
        <>
          <SelectField label="Show" value={view} options={[{ value: "best", label: "Best items" }, { value: "lost", label: "Lost items" }]} onChange={(e) => setView(e.target.value as View)} className="w-36" />
          {view === "best" && <SelectField label="Rank by" value={rank} options={Object.entries(RANKS).map(([value, label]) => ({ value, label }))} onChange={(e) => setRank(e.target.value as Rank)} className="w-36" />}
          <SearchSelectField label="Customer" value={who.customerId} options={[{ value: "", label: "All customers" }, ...options(lookups?.customers)]} onChange={(e) => setWho({ ...who, customerId: e.target.value })} className="w-56" />
          <SearchSelectField label="Employee" value={who.ownerId} options={[{ value: "", label: "Everyone" }, ...options(lookups?.users)]} onChange={(e) => setWho({ ...who, ownerId: e.target.value })} className="w-48" />
        </>
      }
      exportRows={(d) => (view === "best" ? { rows: ranked(d.best), columns: BEST_COLUMNS as ExportColumn<Best | Lost>[] } : { rows: d.lost, columns: LOST_COLUMNS as ExportColumn<Best | Lost>[] })}
    >
      {(d) =>
        view === "best" ? (
          <div className="flex flex-col gap-3">
            <Panel flush>
              <LineTable head={["#", "Item", "Orders", "Quantity", "Order value", "Invoiced", "Cost", "Profit / loss", "Margin"]}>
                {d.best.length === 0 ? (
                  <tr>
                    <Td colSpan={9} className="text-ink-faint">No orders in this period.</Td>
                  </tr>
                ) : (
                  ranked(d.best).map((r, i) => (
                    <tr key={r.productId}>
                      <Td className="text-ink-faint">{i + 1}</Td>
                      <Td>
                        <Link href={`/masters/products/${r.productId}`} className="text-accent-strong hover:underline">{r.product.name}</Link>
                      </Td>
                      <Td num>{r.orders}</Td>
                      <Td num>{qty(r.qty)} {r.product.unit}</Td>
                      <Td num>{money(r.orderValue)}</Td>
                      <Td num>{money(r.revenue)}</Td>
                      <Td num>{money(r.cost)}</Td>
                      <Td num><Profit value={r.profit} /></Td>
                      <Td num>{r.revenue ? pct(marginOf(r.revenue, r.cost)) : "—"}</Td>
                    </tr>
                  ))
                )}
              </LineTable>
            </Panel>
            <p className="text-xs text-ink-faint">Orders dated in the period. Profit is what has been invoiced less the actual costs so far, samples included; items not invoiced yet show costs only.</p>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <Panel title="Why inquiries were lost" flush>
              <LineTable head={["Reason", "Inquiries", "Quoted value"]}>
                {d.lost.length === 0 ? (
                  <tr>
                    <Td colSpan={3} className="text-ink-faint">Nothing was lost in this period.</Td>
                  </tr>
                ) : (
                  byReason(d.lost).map((r) => (
                    <tr key={r.reason}>
                      <Td>{r.reason}</Td>
                      <Td num>{r.inquiries.size}</Td>
                      <Td num>{money(r.value)}</Td>
                    </tr>
                  ))
                )}
              </LineTable>
            </Panel>
            {d.lost.length > 0 && (
              <Panel title="Lost items" flush>
                <LineTable head={["Item", "Inquiry", "Date", "Customer", "Employee", "Quantity", "Quoted price", "Reason"]}>
                  {d.lost.map((r) => (
                    <tr key={r.id}>
                      <Td>{r.description}</Td>
                      <Td>
                        <Link href={`/gifts/inquiries/${r.inquiry.id}`} className="font-mono text-xs text-accent-strong hover:underline">{r.inquiry.no}</Link>
                      </Td>
                      <Td>{date(r.inquiry.date)}</Td>
                      <Td>{r.customer.name}</Td>
                      <Td>{r.inquiry.owner ?? "—"}</Td>
                      <Td num>{qty(r.qty)}</Td>
                      <Td num>{r.quotedPrice === null ? "Not quoted" : money(r.quotedPrice)}</Td>
                      <Td className="text-ink-muted">{r.reason}</Td>
                    </tr>
                  ))}
                </LineTable>
              </Panel>
            )}
          </div>
        )
      }
    </ReportPage>
  );
}
