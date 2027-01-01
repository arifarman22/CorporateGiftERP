"use client";

import { FileSpreadsheet, Printer } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { date, Facts, humanize, LineTable, Loaded, money, Panel, pct, Profit, qty, Stat, Status, Td, useAction, useApi } from "@/components/erp/kit";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { SearchSelectField } from "@/components/ui/form-field";
import { cn } from "@/lib/cn";
import { exportExcel, MONEY_FMT } from "@/lib/export";
import { formatDate } from "@/lib/format";

interface Choice {
  id: string;
  no: string;
  customerPoNo: string | null;
  customer: { name: string };
  inquiry: { no: string } | null;
  purchaseOrders: { no: string }[];
}
interface Event {
  id: string;
  date: string;
  stage: string;
  text: string;
  no?: string;
  href?: string;
  who?: string | null;
  amount?: number;
}
interface Cash {
  id: string;
  date: string;
  no: string;
  href?: string;
  text: string;
  party: string | null;
  account: string | null;
  in: number;
  out: number;
  balance: number;
}
interface Report {
  order: {
    id: string;
    no: string;
    date: string;
    status: string;
    customerPoNo: string | null;
    customerPoDate: string | null;
    deliveryDate: string | null;
    ownerName: string | null;
    customer: { id: string; name: string };
    company: { name: string };
    inquiry: { id: string; no: string } | null;
    quotation: { id: string; no: string; revision: number } | null;
    supplierPos: { id: string; no: string }[];
    totals: { total: number; vat: number };
    billing: { invoicedTotal: number; received: number; credited: number; outstanding: number; advance: number; paidPct: number };
    startedAt: string;
    closedAt: string | null;
    days: number;
  };
  items: { id: string; lineNo: number; description: string; unitPrice: number; orderedQty: number; purchasedQty: number; receivedQty: number; deliveredQty: number; freeQty: number; freeCost: number; invoicedQty: number; returnedQty: number }[];
  events: Event[];
  cash: Cash[];
  money: { in: number; out: number; net: number; taxKept: number; toReceive: number; toPaySuppliers: number; onCredit: number };
  onCredit: { id: string; date: string; no: string; text: string; party: string | null; amount: number }[];
  /** null: the reader may not see it. */
  profit: { estRevenue: number; estCost: number; estProfit: number; estMarginPct: number; revenue: number; goodsCost: number; directCost: number; grossProfit: number; grossMarginPct: number; sampleCost: number; otherCost: number; overhead: number; netProfit: number } | null;
  openPoints: string[];
}

/** One order, chosen by its number or any PO number, from the inquiry to its closing. */
export default function OrderReportPage() {
  const params = useSearchParams();
  const router = useRouter();
  const orderId = params.get("orderId") ?? "";
  const choices = useApi<Choice[]>("/api/finance/reports/orders", { live: false }).data;
  const state = useApi<Report>(orderId ? `/api/finance/reports/order?orderId=${orderId}` : null);
  const { pending, act } = useAction();
  const label = (c: Choice) => [c.customerPoNo && `PO ${c.customerPoNo}`, c.no, c.customer.name, c.inquiry?.no, ...c.purchaseOrders.map((p) => p.no)].filter(Boolean).join(" · ");
  return (
    <PageContainer>
      <PageHead
        title="Order report"
        subtitle={state.data ? `${state.data.order.no} · ${state.data.order.customer.name}${state.data.order.customerPoNo ? ` · PO ${state.data.order.customerPoNo}` : ""}` : "One order from the inquiry to its closing: every step, all money in and out, and the result."}
        actions={
          <>
            <Button disabled={!state.data} onClick={() => window.print()}>
              <Printer aria-hidden="true" className="size-3.5" />
              PDF
            </Button>
            <Button loading={pending === "xlsx"} disabled={!state.data} onClick={() => state.data && void act("xlsx", () => toExcel(state.data!))}>
              <FileSpreadsheet aria-hidden="true" className="size-3.5" />
              Excel
            </Button>
          </>
        }
      />
      <div className="mb-4 max-w-2xl print:hidden">
        <SearchSelectField label="Order or PO number" value={orderId} options={[{ value: "", label: "Type a PO, order, inquiry or customer" }, ...(choices ?? []).map((c) => ({ value: c.id, label: label(c) }))]} onChange={(e) => router.replace(e.target.value ? `/finance/reports/order?orderId=${e.target.value}` : "/finance/reports/order")} />
      </div>
      {!orderId ? <p className="text-[13px] text-ink-faint">Choose an order to see its whole story.</p> : <Loaded state={state}>{(d) => <ReportBody d={d} />}</Loaded>}
    </PageContainer>
  );
}

const ref = (no: string | undefined, href: string | undefined) => (!no ? "—" : href ? <Link href={href} className="font-mono text-xs font-semibold text-accent-strong hover:underline">{no}</Link> : <span className="font-mono text-xs">{no}</span>);

function ReportBody({ d }: { d: Report }) {
  const o = d.order;
  const m = d.money;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 print:grid-cols-4">
        <Stat label="Order value" value={money(o.totals.total)} hint={o.totals.vat ? `incl. VAT ${money(o.totals.vat)}` : undefined} />
        <Stat label="Money in" value={money(m.in)} tone="good" hint={m.taxKept ? `${money(m.taxKept)} VAT and AIT kept back by the customer` : undefined} />
        <Stat label="Money out" value={money(m.out)} />
        <Stat label="In hand from this order" value={money(m.net)} tone={m.net < 0 ? "bad" : "good"} hint={m.net < 0 ? "Our own money is in this order" : "Money in less money out"} />
        <Stat label="Customer still to pay" value={money(m.toReceive)} tone={m.toReceive > 0 ? "warn" : undefined} hint={`${o.billing.paidPct}% paid`} />
        <Stat label="To pay on purchase orders" value={money(m.toPaySuppliers)} tone={m.toPaySuppliers > 0 ? "warn" : undefined} hint="Goods received, not paid yet" />
        {d.profit && <Stat label="Net profit so far" value={money(d.profit.netProfit)} tone={d.profit.netProfit < 0 ? "bad" : "good"} hint={`After ${money(d.profit.overhead)} office cost`} />}
        <Stat label="Time" value={`${o.days} ${o.days === 1 ? "day" : "days"}`} hint={o.closedAt ? `Closed ${date(o.closedAt)}` : `Since ${date(o.startedAt)}, still open`} />
      </div>
      <Panel>
        <Facts
          items={[
            ["Order", <span key="n" className="inline-flex items-center gap-1.5">{ref(o.no, `/gifts/orders/${o.id}`)} <Status status={o.status} /></span>],
            ["Customer", o.customer.name],
            ["Customer PO", o.customerPoNo && `${o.customerPoNo}${o.customerPoDate ? ` · ${date(o.customerPoDate)}` : ""}`],
            ["Ordered By", o.company.name],
            ["Inquiry", o.inquiry ? ref(o.inquiry.no, `/gifts/inquiries/${o.inquiry.id}`) : "Without RFQ (direct order)"],
            ["Quotation", o.quotation && ref(`${o.quotation.no} rev ${o.quotation.revision}`, `/gifts/quotations/${o.quotation.id}`)],
            ["Our purchase orders", o.supplierPos.length > 0 && <span key="p" className="flex flex-wrap gap-x-2">{o.supplierPos.map((p) => <span key={p.id}>{ref(p.no, `/purchase/orders/${p.id}`)}</span>)}</span>],
            ["Employee", o.ownerName],
          ]}
        />
      </Panel>

      <Panel title="Cash flow of this order" flush>
        {d.cash.length === 0 ? (
          <p className="p-4 text-[13px] text-ink-faint">No money came in or went out yet.</p>
        ) : (
          <LineTable
            head={["Date", "No.", "What", "From / to", "Account", "Money in", "Money out", "In hand"]}
            foot={
              <tr>
                <Td colSpan={5}>Total</Td>
                <Td num>{money(m.in)}</Td>
                <Td num>{money(m.out)}</Td>
                <Td num><Profit value={m.net} /></Td>
              </tr>
            }
          >
            {d.cash.map((c) => (
              <tr key={c.id}>
                <Td className="whitespace-nowrap">{date(c.date)}</Td>
                <Td className="whitespace-nowrap">{ref(c.no, c.href)}</Td>
                <Td className="min-w-48">{c.text}</Td>
                <Td>{c.party ?? "—"}</Td>
                <Td>{c.account ?? "—"}</Td>
                <Td num className="text-success">{c.in ? money(c.in) : ""}</Td>
                <Td num className="text-danger">{c.out ? money(c.out) : ""}</Td>
                <Td num><Profit value={c.balance} /></Td>
              </tr>
            ))}
          </LineTable>
        )}
      </Panel>

      {d.onCredit.length > 0 && (
        <Panel title="Costs taken on credit" flush>
          <LineTable head={["Date", "No.", "Cost", "Owed to", "Amount"]} foot={<tr><Td colSpan={4}>Total</Td><Td num>{money(m.onCredit)}</Td></tr>}>
            {d.onCredit.map((c) => (
              <tr key={c.id}>
                <Td className="whitespace-nowrap">{date(c.date)}</Td>
                <Td>{ref(c.no, undefined)}</Td>
                <Td>{c.text}</Td>
                <Td>{c.party ?? "—"}</Td>
                <Td num>{money(c.amount)}</Td>
              </tr>
            ))}
          </LineTable>
          <p className="px-4 py-2.5 text-xs text-ink-faint">These are costs of the order, but not in the cash flow above: a supplier is paid for them together with other debts, not per order. See the supplier under Payable Aging.</p>
        </Panel>
      )}

      {d.profit && <Result p={d.profit} />}

      <Panel title="Every step, from the inquiry to now" flush>
        <LineTable head={["Date", "Stage", "What happened", "No.", "By", "Amount"]}>
          {d.events.map((e, i) => (
            <tr key={e.id} className={cn(i > 0 && d.events[i - 1].stage !== e.stage && "[&>td]:border-t-2 [&>td]:border-t-line-strong")}>
              <Td className="whitespace-nowrap">{date(e.date)}</Td>
              <Td className="font-medium whitespace-nowrap">{e.stage}</Td>
              <Td className="min-w-56">{e.text}</Td>
              <Td className="whitespace-nowrap">{ref(e.no, e.href)}</Td>
              <Td className="text-ink-muted">{e.who ?? ""}</Td>
              <Td num>{e.amount ? money(e.amount) : ""}</Td>
            </tr>
          ))}
        </LineTable>
      </Panel>

      <Panel title="Quantities" flush>
        <LineTable head={["#", "Item", "Price", "Ordered", "Purchased", "Received", "Delivered", "Invoiced", "Returned"]}>
          {d.items.map((i) => (
            <tr key={i.id}>
              <Td className="text-ink-faint">{i.lineNo}</Td>
              <Td className="min-w-40">{i.description}</Td>
              <Td num>{money(i.unitPrice)}</Td>
              {([i.orderedQty, i.purchasedQty, i.receivedQty, i.deliveredQty, i.invoicedQty, i.returnedQty]).map((v, n) => <Td key={n} num>{qty(v)}{n === 3 && i.freeQty > 0 && <span className="block text-xs text-ink-faint">+ {qty(i.freeQty)} free{i.freeCost > 0 && ` (cost ${money(i.freeCost)})`}</span>}</Td>)}
            </tr>
          ))}
        </LineTable>
      </Panel>

      {d.openPoints.length > 0 && (
        <Panel title={`Still open (${d.openPoints.length})`}>
          <ul className="list-disc pl-5 text-[13px] text-ink-muted">
            {d.openPoints.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

function Result({ p }: { p: NonNullable<Report["profit"]> }) {
  const rows: [string, ReactNode, ReactNode, boolean?][] = [
    ["Sales without VAT", money(p.estRevenue), money(p.revenue)],
    ["Cost of the goods", money(p.estCost), money(p.goodsCost + p.directCost)],
    ["Gross profit", <Profit key="e" value={p.estProfit} />, <Profit key="a" value={p.grossProfit} />, true],
    ["Gross margin", pct(p.estMarginPct), pct(p.grossMarginPct)],
    ["Samples and other costs", "", money(p.otherCost)],
    ["Share of office cost", "", money(p.overhead)],
    ["Net profit", "", <Profit key="n" value={p.netProfit} />, true],
  ];
  return (
    <Panel title="Result: as quoted and as it is" flush>
      <LineTable head={["", "Quoted", "Actual so far"]}>
        {rows.map(([label, est, actual, strong]) => (
          <tr key={label} className={cn(strong && "bg-control/60 font-semibold")}>
            <Td>{label}</Td>
            <Td num>{est}</Td>
            <Td num>{actual}</Td>
          </tr>
        ))}
      </LineTable>
      <p className="px-4 py-2.5 text-xs text-ink-faint">Actual sales are what was invoiced, and the goods cost is what was delivered, so profit and cash differ while bills are open.</p>
    </Panel>
  );
}

/** The cash flow and the steps below each other on one sheet. */
function toExcel(d: Report) {
  type Line = { part: string; date: string; no: string; what: string; who: string; in?: number; out?: number; amount?: number };
  const rows: Line[] = [
    ...d.cash.map((c) => ({ part: "Cash flow", date: c.date, no: c.no, what: c.text, who: [c.party, c.account].filter(Boolean).join(" / "), in: c.in || undefined, out: c.out || undefined, amount: c.balance })),
    ...d.onCredit.map((c) => ({ part: "On credit", date: c.date, no: c.no, what: c.text, who: c.party ?? "", amount: c.amount })),
    ...d.events.map((e) => ({ part: `Step: ${humanize(e.stage.toUpperCase())}`, date: e.date, no: e.no ?? "", what: e.text, who: e.who ?? "", amount: e.amount })),
  ];
  return exportExcel<Line>(`order-report-${d.order.no}`, "Order report", [
    { header: "Part", value: (r) => r.part },
    { header: "Date", value: (r) => formatDate(r.date) },
    { header: "No.", value: (r) => r.no },
    { header: "What", value: (r) => r.what },
    { header: "Who", value: (r) => r.who },
    { header: "Money in", value: (r) => r.in, numFmt: MONEY_FMT },
    { header: "Money out", value: (r) => r.out, numFmt: MONEY_FMT },
    { header: "In hand / amount", value: (r) => r.amount, numFmt: MONEY_FMT },
  ], rows, `${d.order.no} · ${d.order.customer.name}${d.order.customerPoNo ? ` · PO ${d.order.customerPoNo}` : ""}`);
}
