"use client";

import Link from "next/link";
import { useState } from "react";
import { LineTable, money, Panel, pct, Profit, Stat, Status, Td } from "@/components/erp/kit";
import { ReportPage } from "@/components/erp/report";
import { SelectField } from "@/components/ui/form-field";
import { MONEY_FMT } from "@/lib/export";
import { marginOf } from "@/lib/money";

interface P {
  estRevenue: number;
  estCost: number;
  estProfit: number;
  revenue: number;
  cogs: number;
  grossProfit: number;
  otherCost: number;
  contribution: number;
  variance: number;
}
interface Row {
  id: string;
  no: string;
  date: string;
  status: string;
  customer: { id: string; name: string };
  total: number;
  profit: P;
}
type Line = { key: string; label: string; href?: string; status?: string; orders: number } & P;

const KEYS: (keyof P)[] = ["estRevenue", "estCost", "estProfit", "revenue", "cogs", "grossProfit", "otherCost", "contribution", "variance"];
const add = (a: P, b: P) => Object.fromEntries(KEYS.map((k) => [k, a[k] + b[k]])) as unknown as P;
const zero = Object.fromEntries(KEYS.map((k) => [k, 0])) as unknown as P;

function group(rows: Row[], by: "order" | "customer"): Line[] {
  if (by === "order") return rows.filter((r) => r.status !== "CANCELLED").map((r) => ({ key: r.id, label: `${r.no} · ${r.customer.name}`, href: `/gifts/orders/${r.id}`, status: r.status, orders: 1, ...r.profit }));
  const map = new Map<string, Line>();
  for (const r of rows.filter((x) => x.status !== "CANCELLED")) {
    const cur = map.get(r.customer.id) ?? { key: r.customer.id, label: r.customer.name, href: `/masters/customers/${r.customer.id}`, orders: 0, ...zero };
    map.set(r.customer.id, { ...cur, ...add(cur, r.profit), orders: cur.orders + 1 });
  }
  return [...map.values()].sort((a, b) => b.grossProfit - a.grossProfit);
}

export default function ProfitabilityPage() {
  const [by, setBy] = useState<"order" | "customer">("order");
  return (
    <ReportPage<Row[], Line>
      title="Order profitability"
      endpoint="/api/gifts/reports/profitability"
      extraFilters={<SelectField label="Group by" value={by} options={[{ value: "order", label: "Order" }, { value: "customer", label: "Customer" }]} onChange={(e) => setBy(e.target.value as "order" | "customer")} className="w-40" />}
      exportRows={(rows) => ({
        rows: group(rows, by),
        columns: [
          { header: by === "order" ? "Order" : "Customer", value: (l) => l.label },
          { header: "Orders", value: (l) => l.orders },
          { header: "Est. revenue", value: (l) => l.estRevenue, numFmt: MONEY_FMT },
          { header: "Est. gross profit", value: (l) => l.estProfit, numFmt: MONEY_FMT },
          { header: "Revenue", value: (l) => l.revenue, numFmt: MONEY_FMT },
          { header: "COGS", value: (l) => l.cogs, numFmt: MONEY_FMT },
          { header: "Gross profit", value: (l) => l.grossProfit, numFmt: MONEY_FMT },
          { header: "Margin %", value: (l) => marginOf(l.revenue, l.cogs) },
          { header: "Other costs", value: (l) => l.otherCost, numFmt: MONEY_FMT },
          { header: "Contribution", value: (l) => l.contribution, numFmt: MONEY_FMT },
          { header: "Variance", value: (l) => l.variance, numFmt: MONEY_FMT },
        ],
      })}
    >
      {(rows) => {
        const lines = group(rows, by);
        const t = lines.reduce((s, l) => add(s, l), zero);
        return (
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Recognised revenue" value={money(t.revenue)} hint={`${rows.length} orders`} />
              <Stat label="Actual gross profit" value={money(t.grossProfit)} tone={t.grossProfit < 0 ? "bad" : "good"} hint={`Margin ${pct(marginOf(t.revenue, t.cogs))}`} />
              <Stat label="Order contribution" value={money(t.contribution)} hint="After samples and other order costs" />
              <Stat label="Estimated gross profit" value={money(t.estProfit)} hint={`Variance ${money(t.variance)}`} />
            </div>
            <Panel flush>
              <LineTable
                head={[by === "order" ? "Order" : "Customer", "Est. GP", "Revenue", "COGS", "Gross profit", "Margin", "Other costs", "Contribution", "Variance"]}
                foot={
                  <tr>
                    <Td>Total</Td>
                    <Td num>{money(t.estProfit)}</Td>
                    <Td num>{money(t.revenue)}</Td>
                    <Td num>{money(t.cogs)}</Td>
                    <Td num><Profit value={t.grossProfit} /></Td>
                    <Td num>{pct(marginOf(t.revenue, t.cogs))}</Td>
                    <Td num>{money(t.otherCost)}</Td>
                    <Td num><Profit value={t.contribution} /></Td>
                    <Td num><Profit value={t.variance} /></Td>
                  </tr>
                }
              >
                {lines.length === 0 ? (
                  <tr>
                    <Td colSpan={9} className="text-ink-faint">No orders in this period.</Td>
                  </tr>
                ) : (
                  lines.map((l) => (
                    <tr key={l.key}>
                      <Td>
                        <span className="flex flex-wrap items-center gap-2">
                          {l.href ? <Link href={l.href} className="text-accent-strong hover:underline">{l.label}</Link> : l.label}
                          {l.status && <Status status={l.status} />}
                          {by === "customer" && <span className="text-xs text-ink-faint">{l.orders} orders</span>}
                        </span>
                      </Td>
                      <Td num>{money(l.estProfit)}</Td>
                      <Td num>{money(l.revenue)}</Td>
                      <Td num>{money(l.cogs)}</Td>
                      <Td num><Profit value={l.grossProfit} /></Td>
                      <Td num>{pct(marginOf(l.revenue, l.cogs))}</Td>
                      <Td num>{money(l.otherCost)}</Td>
                      <Td num><Profit value={l.contribution} /></Td>
                      <Td num><Profit value={l.variance} /></Td>
                    </tr>
                  ))
                )}
              </LineTable>
            </Panel>
            <p className="text-xs text-ink-faint">Orders dated in the period. Revenue is invoiced less discounts and credit notes; net profit needs the overhead allocation and is not shown.</p>
          </div>
        );
      }}
    </ReportPage>
  );
}
