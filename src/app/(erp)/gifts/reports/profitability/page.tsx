"use client";

import Link from "next/link";
import { useState } from "react";
import { LineTable, money, Panel, pct, Profit, Stat, Status, Td } from "@/components/erp/kit";
import { ReportPage } from "@/components/erp/report";
import { options, useLookups } from "@/components/erp/lookups";
import { SearchSelectField, SelectField, TextField } from "@/components/ui/form-field";
import { MONEY_FMT } from "@/lib/export";
import { formatDate } from "@/lib/format";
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
  customerPoNo: string | null;
  supplierPos: string[];
  owner: { id: string; name: string | null } | null;
  customer: { id: string; name: string };
  company: { id: string; name: string };
  total: number;
  profit: P;
}
type Line = { key: string; label: string; href?: string; status?: string; orders: number } & P;

const KEYS: (keyof P)[] = ["estRevenue", "estCost", "estProfit", "revenue", "cogs", "grossProfit", "otherCost", "contribution", "variance"];
const add = (a: P, b: P) => Object.fromEntries(KEYS.map((k) => [k, a[k] + b[k]])) as unknown as P;
const zero = Object.fromEntries(KEYS.map((k) => [k, 0])) as unknown as P;

const GROUPS = { order: "Order / PO", week: "Week", month: "Month", company: "Our company", customer: "Customer", employee: "Employee" } as const;
type GroupBy = keyof typeof GROUPS;

/** Weeks run Sunday to Saturday (Bangladesh working week). */
function weekStart(iso: string) {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.toISOString().slice(0, 10);
}
const plusDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * 86_400_000).toISOString().slice(0, 10);

/** What a row is grouped under. */
function bucketOf(r: Row, by: Exclude<GroupBy, "order">): { key: string; label: string; href?: string } {
  if (by === "customer") return { key: r.customer.id, label: r.customer.name, href: `/masters/customers/${r.customer.id}` };
  if (by === "company") return { key: r.company.id, label: r.company.name };
  if (by === "employee") return { key: r.owner?.id ?? "none", label: r.owner?.name ?? "Not assigned" };
  if (by === "month") return { key: r.date.slice(0, 7), label: new Date(`${r.date.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }) };
  const start = weekStart(r.date);
  return { key: start, label: `${formatDate(start)} – ${formatDate(plusDays(start, 6))}` };
}

function group(rows: Row[], by: GroupBy): Line[] {
  if (by === "order") return rows.filter((r) => r.status !== "CANCELLED").map((r) => ({ key: r.id, label: `${r.no} · ${r.customer.name}${r.customerPoNo ? ` · PO ${r.customerPoNo}` : ""}`, href: `/gifts/orders/${r.id}`, status: r.status, orders: 1, ...r.profit }));
  const map = new Map<string, Line>();
  for (const r of rows.filter((x) => x.status !== "CANCELLED")) {
    const bucket = bucketOf(r, by);
    const cur = map.get(bucket.key) ?? { ...bucket, orders: 0, ...zero };
    map.set(bucket.key, { ...cur, ...add(cur, r.profit), orders: cur.orders + 1 });
  }
  // Periods in date order, people and customers by profit.
  return [...map.values()].sort((a, b) => (by === "week" || by === "month" ? a.key.localeCompare(b.key) : b.grossProfit - a.grossProfit));
}

export default function ProfitabilityPage() {
  const lookups = useLookups();
  const [by, setBy] = useState<GroupBy>("order");
  const [who, setWho] = useState({ customerId: "", ownerId: "", companyId: "", po: "" });
  const shown = (rows: Row[]) => rows.filter((r) => (!who.companyId || r.company.id === who.companyId) && (!who.customerId || r.customer.id === who.customerId) && (!who.ownerId || r.owner?.id === who.ownerId) && [r.no, r.customerPoNo, ...r.supplierPos].join(" ").toLowerCase().includes(who.po.trim().toLowerCase()));
  return (
    <ReportPage<Row[], Line>
      title="Order profitability"
      endpoint="/api/gifts/reports/profitability"
      extraFilters={
        <>
          <SelectField label="Group by" value={by} options={Object.entries(GROUPS).map(([value, label]) => ({ value, label }))} onChange={(e) => setBy(e.target.value as GroupBy)} className="w-40" />
          <SelectField label="Our company" value={who.companyId} options={[{ value: "", label: "All companies" }, ...(lookups?.companies ?? []).map((c) => ({ value: c.id, label: c.name }))]} onChange={(e) => setWho({ ...who, companyId: e.target.value })} className="w-48" />
          <SearchSelectField label="Customer" value={who.customerId} options={[{ value: "", label: "All customers" }, ...options(lookups?.customers)]} onChange={(e) => setWho({ ...who, customerId: e.target.value })} className="w-56" />
          <SearchSelectField label="Employee" value={who.ownerId} options={[{ value: "", label: "Everyone" }, ...options(lookups?.users)]} onChange={(e) => setWho({ ...who, ownerId: e.target.value })} className="w-48" />
          <TextField label="PO or order number" value={who.po} onChange={(e) => setWho({ ...who, po: e.target.value })} placeholder="Customer PO, our PO…" className="w-48" />
        </>
      }
      exportRows={(rows) => ({
        rows: group(shown(rows), by),
        columns: [
          { header: GROUPS[by], value: (l) => l.label },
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
        const lines = group(shown(rows), by);
        const t = lines.reduce((s, l) => ({ ...add(s, l), orders: s.orders + l.orders }), { ...zero, orders: 0 });
        return (
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Recognised revenue" value={money(t.revenue)} hint={`${t.orders} orders`} />
              <Stat label="Actual gross profit" value={money(t.grossProfit)} tone={t.grossProfit < 0 ? "bad" : "good"} hint={`Margin ${pct(marginOf(t.revenue, t.cogs))}`} />
              <Stat label="Order contribution" value={money(t.contribution)} hint="After samples and other order costs" />
              <Stat label="Estimated gross profit" value={money(t.estProfit)} hint={`Variance ${money(t.variance)}`} />
            </div>
            <Panel flush>
              <LineTable
                head={[GROUPS[by], "Est. GP", "Revenue", "COGS", "Gross profit", "Margin", "Other costs", "Contribution", "Variance"]}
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
                          {by !== "order" && <span className="text-xs text-ink-faint">{l.orders} order{l.orders === 1 ? "" : "s"}</span>}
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
