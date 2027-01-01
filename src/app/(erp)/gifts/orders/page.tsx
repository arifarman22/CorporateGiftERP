"use client";

import { useState } from "react";
import { CompanyFilter, type CompanyName } from "@/components/erp/company-field";
import { Bar, date, ListPage, money, NewButton, Num, PoCell, Profit, Status } from "@/components/erp/kit";
import { paymentLabel } from "@/components/gifts/payment";
import { SelectField } from "@/components/ui/form-field";
import { useSession } from "@/lib/auth/session";
import { todayIso } from "@/lib/validation";

interface Row {
  id: string;
  no: string;
  date: string;
  status: string;
  customer: { name: string };
  company: CompanyName;
  customerPoNo: string | null;
  deliveryDate: string | null;
  total: number;
  purchasedPct: number;
  receivedPct: number;
  deliveredPct: number;
  invoicedPct: number;
  outstanding: number;
  released: boolean;
  direct: boolean;
  supplierPos: string[];
  paymentStatus: string;
  paidPct: number;
  expected: { amount: number; date: string | null };
  profit?: { estProfit: number; grossProfit: number; contribution: number };
}

const posOf = (r: Row) => [...(r.customerPoNo ? [r.customerPoNo] : []), ...r.supplierPos];

const PENDING = ["CONFIRMED", "IN_PROCUREMENT", "PARTIALLY_DELIVERED"];
const VIEWS: Record<string, (r: Row) => boolean> = {
  all: () => true,
  release: (r) => !r.released && PENDING.includes(r.status),
  pending: (r) => PENDING.includes(r.status),
  unbilled: (r) => r.status !== "CANCELLED" && r.deliveredPct > 0 && r.invoicedPct < r.deliveredPct,
  unpaid: (r) => r.outstanding > 0,
};

export default function OrdersPage() {
  const { can } = useSession();
  const profit = can("profit:view");
  const [view, setView] = useState("all");
  const [route, setRoute] = useState("");
  const [companyId, setCompanyId] = useState("");
  const today = todayIso();
  return (
    <ListPage<Row>
      title="Sales orders"
      subtitle="Confirmed customer orders: procurement, delivery, billing and profit per order."
      endpoint="/api/gifts/orders"
      actions={<NewButton href="/gifts/orders/new" label="New order" permission="gifts:create" />}
      rowFilter={(r) => VIEWS[view](r) && (!companyId || r.company.id === companyId) && (!route || (route === "direct") === r.direct)}
      above={(rows) => (
        <div className="flex flex-wrap gap-3">
          <SelectField
            label="Show"
            value={view}
            options={[
              { value: "all", label: "All orders" },
              { value: "release", label: `Waiting for release (${rows.filter(VIEWS.release).length})` },
              { value: "pending", label: `Pending orders (${rows.filter(VIEWS.pending).length})` },
              { value: "unbilled", label: `Delivered, not billed (${rows.filter(VIEWS.unbilled).length})` },
              { value: "unpaid", label: `Payment outstanding (${rows.filter(VIEWS.unpaid).length})` },
            ]}
            onChange={(e) => setView(e.target.value)}
            className="w-64"
          />
          <SelectField
            label="RFQ"
            value={route}
            options={[
              { value: "", label: "With and without RFQ" },
              { value: "rfq", label: `With RFQ (${rows.filter((r) => !r.direct).length})` },
              { value: "direct", label: `Without RFQ (${rows.filter((r) => r.direct).length})` },
            ]}
            onChange={(e) => setRoute(e.target.value)}
            className="w-52"
          />
          <CompanyFilter rows={rows} value={companyId} onChange={setCompanyId} />
        </div>
      )}
      rowHref={(r) => `/gifts/orders/${r.id}`}
      rowLabel={(r) => r.no}
      searchText={(r) => `${r.no} ${r.customer.name} ${r.company.name} ${r.status} ${r.direct ? "direct without rfq" : "with rfq"}`}
      searchPlaceholder="Search order, customer or PO…"
      poOf={posOf}
      columns={[
        { id: "no", header: "Order", cell: (r) => <span className="flex flex-col"><span className="font-mono text-xs font-semibold">{r.no}</span><span className="text-xs text-ink-faint">{r.direct ? "Without RFQ" : "With RFQ"}</span></span>, sortValue: (r) => r.no },
        { id: "customer", header: "Customer", cell: (r) => r.customer.name, sortValue: (r) => r.customer.name },
        { id: "po", header: "PO number", cell: (r) => <PoCell pos={posOf(r)} />, sortValue: (r) => posOf(r)[0] ?? "", hideBelow: "md" },
        { id: "company", header: "Ordered By", cell: (r) => r.company.name, sortValue: (r) => r.company.name, hideBelow: "lg" },
        { id: "delivery", header: "Delivery by", cell: (r) => (r.deliveryDate ? <span className={PENDING.includes(r.status) && r.deliveryDate.slice(0, 10) < today ? "font-medium text-danger" : ""}>{date(r.deliveryDate)}</span> : "—"), sortValue: (r) => r.deliveryDate ?? "", hideBelow: "md" },
        { id: "total", header: "Value", cell: (r) => <Num>{money(r.total)}</Num>, sortValue: (r) => r.total, className: "text-right" },
        { id: "delivered", header: "Delivered", cell: (r) => <Bar value={r.deliveredPct} label={`Purchased ${r.purchasedPct}%, received ${r.receivedPct}%, delivered ${r.deliveredPct}%`} />, sortValue: (r) => r.deliveredPct, hideBelow: "md" },
        { id: "invoiced", header: "Invoiced", cell: (r) => <Bar value={r.invoicedPct} />, sortValue: (r) => r.invoicedPct, hideBelow: "lg" },
        { id: "due", header: "Receivable", cell: (r) => <Num tone={r.outstanding > 0 ? undefined : "muted"}>{money(r.outstanding)}{r.expected.date && <span className={r.outstanding > 0 && r.expected.date.slice(0, 10) < today ? "block text-xs text-danger" : "block text-xs text-ink-faint"}>by {date(r.expected.date)}</span>}{r.status !== "CANCELLED" && <span className="mt-1 block"><Status status={r.paymentStatus} label={paymentLabel(r)} /></span>}</Num>, sortValue: (r) => r.outstanding, className: "text-right", hideBelow: "lg" },
        ...(profit ? [{ id: "gp", header: "Gross profit", cell: (r: Row) => <Profit value={r.profit?.grossProfit ?? 0} />, sortValue: (r: Row) => r.profit?.grossProfit ?? 0, className: "text-right", hideBelow: "lg" as const }] : []),
        { id: "status", header: "Status", cell: (r) => (VIEWS.release(r) ? <Status status="PENDING_APPROVAL" label="To release" /> : <Status status={r.status} />), sortValue: (r) => (VIEWS.release(r) ? "" : r.status) },
      ]}
      footer={(rows) => ({ total: <Num>{money(rows.reduce((t, r) => t + r.total, 0))}</Num>, due: <Num>{money(rows.reduce((t, r) => t + r.outstanding, 0))}</Num> })}
    />
  );
}
