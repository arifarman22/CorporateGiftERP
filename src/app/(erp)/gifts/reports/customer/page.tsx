"use client";

import { Printer } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { date, humanize, LineTable, Loaded, money, Panel, qty, Stat, Status, Td, useApi } from "@/components/erp/kit";
import { options, useLookups } from "@/components/erp/lookups";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { SearchSelectField } from "@/components/ui/form-field";

interface Doc {
  id: string;
  no: string;
  date: string;
  status: string;
}
interface Report {
  customer: { id: string; code: string; name: string; phone: string | null; email: string | null; billingAddress: string | null; contactPerson: string | null; creditDays: number };
  /** null: the reader may not see it. */
  totals: { ordered: number; invoiced: number | null; received: number | null; advance: number | null; due: number | null; profit: { revenue: number; contribution: number; overhead: number; net: number } | null };
  inquiries: (Doc & { ownerName: string | null; items: { description: string; qty: number }[] })[];
  quotations: (Doc & { revision: number; total: number })[];
  orders: (Doc & { customerPoNo: string | null; total: number; deliveredPct: number; invoicedTotal: number; outstanding: number; profit?: { netProfit: number } })[];
  purchases: (Doc & { supplier: { name: string }; giftOrder: { no: string } | null; total: number; paid: number })[] | null;
  deliveries: (Doc & { receivedBy: string | null; order: { no: string }; qty: number })[];
  invoices: (Doc & { dueDate: string | null; order: { no: string }; total: number; paid: number; credited: number; due: number })[] | null;
  receipts: (Doc & { method: string; reference: string | null; account: { name: string } | null; amount: number; advance: number })[] | null;
  creditNotes: (Doc & { reason: string; total: number; invoice: { no: string } })[] | null;
}

/** All data of one customer on one page. */
export default function CustomerReportPage() {
  const params = useSearchParams();
  const lookups = useLookups();
  const [customerId, setCustomerId] = useState(params.get("customerId") ?? "");
  const state = useApi<Report>(customerId ? `/api/gifts/reports/customer?customerId=${customerId}` : null);
  return (
    <PageContainer>
      <PageHead
        title="Customer report"
        subtitle="Everything about one customer: inquiries, quotations, orders, purchases, challans, invoices, payments and dues."
        actions={
          <Button disabled={!state.data} onClick={() => window.print()}>
            <Printer aria-hidden="true" className="size-3.5" />
            PDF
          </Button>
        }
      />
      <div className="mb-4 max-w-md print:hidden">
        <SearchSelectField label="Customer" value={customerId} options={[{ value: "", label: "Choose a customer" }, ...options(lookups?.customers)]} onChange={(e) => setCustomerId(e.target.value)} />
      </div>
      {!customerId ? <p className="text-[13px] text-ink-faint">Choose a customer to see all their data.</p> : <Loaded state={state}>{(d) => <ReportBody d={d} />}</Loaded>}
    </PageContainer>
  );
}

function ReportBody({ d }: { d: Report }) {
  const t = d.totals;
  const mono = (no: string) => <span className="font-mono text-xs">{no}</span>;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-[13px] text-ink-muted">
        <Link href={`/masters/customers/${d.customer.id}`} className="font-semibold text-accent-strong hover:underline">{d.customer.name}</Link> ({d.customer.code})
        {[d.customer.contactPerson, d.customer.phone, d.customer.billingAddress].filter(Boolean).map((v) => ` · ${v}`)}
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Stat label="Ordered" value={money(t.ordered)} hint={`${d.orders.length} ${d.orders.length === 1 ? "order" : "orders"}, with VAT`} />
        {t.invoiced !== null && <Stat label="Invoiced" value={money(t.invoiced)} />}
        {t.received !== null && <Stat label="Received" value={money(t.received)} />}
        {t.advance !== null && <Stat label="Advance held" value={money(t.advance)} hint="Not used on an invoice yet" />}
        {t.due !== null && <Stat label="Due" value={money(t.due)} tone={t.due > 0 ? "warn" : undefined} />}
        {t.profit && <Stat label="Net profit" value={money(t.profit.net)} tone={t.profit.net < 0 ? "bad" : "good"} hint={`After ${money(t.profit.overhead)} office cost`} />}
      </div>
      <Section title="Sales orders" rows={d.orders} href="/gifts/orders" head={["Customer PO", "Value", "Delivered", "Invoiced", "Due", ...(t.profit ? ["Net profit"] : [])]} cells={(r) => [r.customerPoNo ?? "—", money(r.total), `${r.deliveredPct}%`, money(r.invoicedTotal), money(r.outstanding), ...(r.profit ? [money(r.profit.netProfit)] : [])]} text={1} />
      <Section title="Inquiries" rows={d.inquiries} href="/gifts/inquiries" head={["Items", "Employee"]} cells={(r) => [r.items.map((i) => `${i.description} × ${qty(i.qty)}`).join(", "), r.ownerName ?? "—"]} text={2} />
      <Section title="Quotations" rows={d.quotations} href="/gifts/quotations" head={["Revision", "Value"]} cells={(r) => [r.revision, money(r.total)]} />
      {d.purchases && <Section title="Purchase orders for this customer" rows={d.purchases} href="/purchase/orders" head={["Supplier", "For order", "Value", "Paid"]} cells={(r) => [r.supplier.name, mono(r.giftOrder?.no ?? "—"), money(r.total), money(r.paid)]} text={2} />}
      <Section title="Delivery challans" rows={d.deliveries} href="/gifts/deliveries" head={["Order", "Received by", "Pieces"]} cells={(r) => [mono(r.order.no), r.receivedBy ?? "—", qty(r.qty)]} text={2} />
      {d.invoices && <Section title="Invoices" rows={d.invoices} href="/gifts/invoices" head={["Order", "Due date", "Total", "Received", "Credited", "Due"]} cells={(r) => [mono(r.order.no), r.dueDate ? date(r.dueDate) : "—", money(r.total), money(r.paid), money(r.credited), money(r.due)]} text={2} />}
      {d.receipts && <Section title="Payments received" rows={d.receipts} href="/finance/receipts" head={["Method", "Into account", "Amount", "Held as advance"]} cells={(r) => [`${humanize(r.method)}${r.reference ? ` · ${r.reference}` : ""}`, r.account?.name ?? "—", money(r.amount), money(r.advance)]} text={2} />}
      {d.creditNotes && d.creditNotes.length > 0 && <Section title="Credit notes" rows={d.creditNotes} head={["Invoice", "Reason", "Amount"]} cells={(r) => [mono(r.invoice.no), r.reason, money(r.total)]} text={2} />}
    </div>
  );
}

/** One kind of document: number, date, its own columns (the first `text` of them are words, the rest numbers) and the status. */
function Section<T extends Doc>({ title, rows, href, head, cells, text = 0 }: { title: string; rows: T[]; href?: string; head: string[]; cells: (row: T) => ReactNode[]; text?: number }) {
  return (
    <Panel title={`${title} (${rows.length})`} flush>
      {rows.length === 0 ? (
        <p className="p-4 text-[13px] text-ink-faint">None.</p>
      ) : (
        <LineTable head={["No.", "Date", ...head, ...(rows[0].status ? ["Status"] : [])]}>
          {rows.map((r) => (
            <tr key={r.id}>
              <Td className="font-mono text-xs font-semibold whitespace-nowrap">{href ? <Link href={`${href}/${r.id}`} className="text-accent-strong hover:underline">{r.no}</Link> : r.no}</Td>
              <Td className="whitespace-nowrap">{date(r.date)}</Td>
              {cells(r).map((c, i) => <Td key={i} num={i >= text}>{c}</Td>)}
              {r.status && <Td><Status status={r.status} /></Td>}
            </tr>
          ))}
        </LineTable>
      )}
    </Panel>
  );
}
