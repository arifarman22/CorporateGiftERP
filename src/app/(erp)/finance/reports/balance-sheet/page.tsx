"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { date, LineTable, money, Panel, Profit, Td } from "@/components/erp/kit";
import { ReportPage } from "@/components/erp/report";
import { TextField } from "@/components/ui/form-field";
import { MONEY_FMT } from "@/lib/export";

interface Line { id: string; code: string; name: string; amount: number }
interface Bs { assets: Line[]; liabilities: Line[]; equity: Line[]; totalAssets: number; totalLiabilities: number; totalEquity: number; orders: Results }
/** Profit or loss of every order; with the unallocated rows it is the profit in the equity. */
interface Results {
  rows: { id: string; no: string; date: string; customerPoNo: string | null; customer: { name: string }; purchaseOrders: { id: string; no: string }[]; sales: number; goods: number; direct: number; sample: number; other: number; profit: number; overhead: number; net: number }[];
  unallocated: { label: string; amount: number }[];
  ordersNet: number;
  total: number;
}
type Flat = { section: string; label: string; amount: number };

function OrderResults({ results: d }: { results: Results }) {
  const [po, setPo] = useState("");
  const wanted = po.trim().toLowerCase();
  const rows = d.rows.filter((r) => [r.no, r.customerPoNo, r.customer.name, ...r.purchaseOrders.map((p) => p.no)].join(" ").toLowerCase().includes(wanted));
  const sum = (of: (r: Results["rows"][number]) => number) => money(rows.reduce((t, r) => t + of(r), 0));
  return (
    <Panel title="Profit or loss per sales order / PO" flush>
      <div className="p-3">
        <TextField label="Find by PO" value={po} onChange={(e) => setPo(e.target.value)} placeholder="Customer PO, our PO, order or customer" className="w-full sm:w-72" />
      </div>
      <LineTable
        head={["Sales order", "Customer PO / our POs", "Sales", "Goods cost", "Direct costs", "Samples", "Other", "Order profit", "Office share", "Net profit"]}
        foot={
          <>
            <tr>
              <Td colSpan={2}>{wanted ? `${rows.length} of ${d.rows.length} orders` : "All orders"}</Td>
              <Td num>{sum((r) => r.sales)}</Td>
              <Td num>{sum((r) => r.goods)}</Td>
              <Td num>{sum((r) => r.direct)}</Td>
              <Td num>{sum((r) => r.sample)}</Td>
              <Td num>{sum((r) => r.other)}</Td>
              <Td num>{sum((r) => r.profit)}</Td>
              <Td num>{sum((r) => r.overhead)}</Td>
              <Td num><Profit value={wanted ? rows.reduce((t, r) => t + r.net, 0) : d.ordersNet} /></Td>
            </tr>
            {!wanted && d.unallocated.map((r) => (
              <tr key={r.label} className="font-normal text-ink-muted">
                <Td colSpan={9}>{r.label}</Td>
                <Td num><Profit value={r.amount} /></Td>
              </tr>
            ))}
            {!wanted && (
              <tr>
                <Td colSpan={9}>= Profit / loss to date (same as in the equity above)</Td>
                <Td num><Profit value={d.total} /></Td>
              </tr>
            )}
          </>
        }
      >
        {rows.map((r) => (
          <tr key={r.id}>
            <Td>
              <Link href={`/gifts/orders/${r.id}`} className="font-mono text-xs font-semibold text-accent-strong hover:underline">{r.no}</Link>
              <span className="block text-xs text-ink-faint">{r.customer.name} · {date(r.date)}</span>
            </Td>
            <Td className="text-xs">
              {r.customerPoNo ?? "—"}
              {r.purchaseOrders.map((p) => <Link key={p.id} href={`/purchase/orders/${p.id}`} className="block font-mono text-ink-faint hover:underline">{p.no}</Link>)}
            </Td>
            <Td num>{money(r.sales)}</Td>
            <Td num>{money(r.goods)}</Td>
            <Td num>{money(r.direct)}</Td>
            <Td num>{money(r.sample)}</Td>
            <Td num>{money(r.other)}</Td>
            <Td num><Profit value={r.profit} /></Td>
            <Td num>{money(r.overhead)}</Td>
            <Td num><Profit value={r.net} /></Td>
          </tr>
        ))}
      </LineTable>
    </Panel>
  );
}

export default function BalanceSheetPage() {
  return (
    <ReportPage<Bs, Flat>
      title="Balance sheet"
      byCompany="common"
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
          ...d.orders.rows.map((r) => ({ section: "Profit / loss per order", label: `${r.no} ${r.customer.name}`, amount: r.net })),
          ...d.orders.unallocated.map((r) => ({ section: "Profit / loss per order", label: r.label, amount: r.amount })),
          { section: "Profit / loss per order", label: "Profit / loss to date", amount: d.orders.total },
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
          <div className="flex flex-col gap-4">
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
            <OrderResults results={d.orders} />
          </div>
        );
      }}
    </ReportPage>
  );
}
