"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { LineTable, Loaded, money, Panel, pct, qty, Stat, Td, useApi } from "@/components/erp/kit";
import { options, useLookups } from "@/components/erp/lookups";
import { yearStart } from "@/components/erp/report";
import { BusinessNotReady } from "@/components/layout/business-not-ready";
import { PageContainer, PageHead } from "@/components/layout/page";
import { SearchSelectField, TextField } from "@/components/ui/form-field";
import { useSession } from "@/lib/auth/session";
import { businessInfo } from "@/lib/business";
import { cn } from "@/lib/cn";
import { todayIso } from "@/lib/validation";

interface RfqCount {
  received: number;
  pending: number;
  submitted: number;
  won: number;
  lost: number;
  winRate: number | null;
}
interface Dashboard {
  pipeline: { received: number; pending: number; submitted: number; won: number; lost: number; byEmployee: ({ id: string; name: string } & RfqCount)[]; openInquiries: number; openQuotationValue: number; openQuotations: number; pendingApproval: number; conversionRate: number | null; followUpsDue: number; quotesOverdue: number };
  fulfilment: { confirmed: number; inProcurement: number; partiallyDelivered: number; deliveredNotClosed: number; lateDeliveries: number; overduePurchaseOrders: number; pendingApprovalPos: number };
  reminders: Record<"deliveries" | "bills" | "payments" | "followUps", { count: number; late: number }>;
  profitability: null | {
    orders: number;
    orderValue: number;
    estProfit: number;
    revenue: number;
    grossProfit: number;
    contribution: number;
    variance: number;
    byCustomer: { name: string; estProfit: number; grossProfit: number; revenue: number; orders: number }[];
    trend: { month: string; revenue: number; grossProfit: number }[];
  };
  finance: null | { cash: number; bank: number; receivables: number; overdueReceivables: number; customerAdvances: number; payables: number; overduePayables: number; topDebtors: { name: string; total: number; overdue: number }[] };
  inventory: { stockValue: number | null; unitsOnHand: number; unitsReserved: number; movementsInPeriod: number };
}

function Group({ title, children, href, className }: { title: string; children: ReactNode; href?: string; className?: string }) {
  return (
    <section className="flex flex-col gap-2" aria-label={title}>
      <h2 className="flex items-center justify-between text-sm font-semibold text-ink">
        {title}
        {href && (
          <Link href={href} className="text-xs font-medium text-accent-strong hover:underline">
            Open
          </Link>
        )}
      </h2>
      <div className={cn("grid gap-3 sm:grid-cols-2 lg:grid-cols-4", className)}>{children}</div>
    </section>
  );
}

function DueStat({ label, value }: { label: string; value: { count: number; late: number } }) {
  return <Stat label={label} value={value.count} tone={value.late > 0 ? "bad" : value.count > 0 ? "warn" : "good"} hint={value.late > 0 ? `${value.late} already late` : "None late"} />;
}

const month = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });

/** The dashboard of the business picked in the navbar. */
export default function DashboardPage() {
  const { business } = useSession();
  return businessInfo(business).ready ? <GiftsDashboard /> : <BusinessNotReady />;
}

function GiftsDashboard() {
  const { user, can } = useSession();
  const lookups = useLookups();
  const [f, setF] = useState({ from: yearStart(), to: todayIso(), customerId: "", ownerId: "" });
  const state = useApi<Dashboard>(`/api/dashboard?from=${f.from}&to=${f.to}&customerId=${f.customerId}&ownerId=${f.ownerId}`);

  return (
    <PageContainer>
      <PageHead title="Corporate Gifts dashboard" subtitle={`Welcome, ${user?.name ?? ""}`} />
      <div className="mb-4 flex flex-wrap items-end gap-3 rounded border border-line bg-surface p-3 shadow-xs">
        <TextField label="From" type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value || f.from })} className="w-40" />
        <TextField label="To" type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value || f.to })} className="w-40" />
        <SearchSelectField label="Customer" value={f.customerId} options={[{ value: "", label: "All customers" }, ...options(lookups?.customers)]} onChange={(e) => setF({ ...f, customerId: e.target.value })} className="w-56" />
        <SearchSelectField label="Employee" value={f.ownerId} options={[{ value: "", label: "Everyone" }, ...options(lookups?.users)]} onChange={(e) => setF({ ...f, ownerId: e.target.value })} className="w-48" />
      </div>
      <Loaded state={state}>
        {(d) => (
          <div className="flex flex-col gap-6">
            <Group title="Inquiries (RFQ) in period" href="/gifts/inquiries" className="lg:grid-cols-5">
              <Stat label="Total received" value={d.pipeline.received} />
              <Stat label="Pending" value={d.pipeline.pending} hint="Not quoted yet" tone={d.pipeline.pending > 0 ? "warn" : undefined} />
              <Stat label="Quotation submitted" value={d.pipeline.submitted} hint="Waiting for the customer" />
              <Stat label="Won" value={d.pipeline.won} tone={d.pipeline.won > 0 ? "good" : undefined} />
              <Stat label="Lost" value={d.pipeline.lost} tone={d.pipeline.lost > 0 ? "bad" : undefined} />
            </Group>

            <Panel title="By employee" flush>
              <LineTable head={["Employee", "Received", "Pending", "Submitted", "Won", "Lost", "Win rate"]}>
                {d.pipeline.byEmployee.length === 0 ? (
                  <tr>
                    <Td colSpan={7} className="text-ink-faint">No inquiries in this period.</Td>
                  </tr>
                ) : (
                  d.pipeline.byEmployee.map((e) => (
                    <tr key={e.id}>
                      <Td>{e.name}</Td>
                      <Td num>{e.received}</Td>
                      <Td num>{e.pending}</Td>
                      <Td num>{e.submitted}</Td>
                      <Td num className={e.won ? "text-success" : ""}>{e.won}</Td>
                      <Td num className={e.lost ? "text-danger" : ""}>{e.lost}</Td>
                      <Td num>{e.winRate === null ? "—" : `${e.winRate}%`}</Td>
                    </tr>
                  ))
                )}
              </LineTable>
            </Panel>

            {can("gifts:view") && (
              <Group title="Due in the next 7 days" href="/gifts/reminders">
                <DueStat label="Due for delivery" value={d.reminders.deliveries} />
                <DueStat label="Bills to submit" value={d.reminders.bills} />
                <DueStat label="Customer payments due" value={d.reminders.payments} />
                <DueStat label="Follow-ups" value={d.reminders.followUps} />
              </Group>
            )}

            <Group title="Sales pipeline" href="/gifts/quotations">
              <Stat label="Open inquiries" value={d.pipeline.openInquiries} hint="Pending or quoted, any date" />
              <Stat label="Open quotations" value={money(d.pipeline.openQuotationValue)} hint={`${d.pipeline.openQuotations} quotations · ${d.pipeline.pendingApproval} awaiting approval`} tone={d.pipeline.pendingApproval > 0 ? "warn" : undefined} />
              <Stat label="Win rate" value={d.pipeline.conversionRate === null ? "—" : `${d.pipeline.conversionRate}%`} hint="Won ÷ (won + lost), inquiries in period" />
              <Stat label="Needs attention" value={d.pipeline.followUpsDue + d.pipeline.quotesOverdue} tone={d.pipeline.followUpsDue + d.pipeline.quotesOverdue > 0 ? "bad" : "good"} hint={`${d.pipeline.followUpsDue} follow-ups due · ${d.pipeline.quotesOverdue} quotes overdue`} />
            </Group>

            <Group title="Order fulfilment" href="/gifts/orders">
              <Stat label="Confirmed" value={d.fulfilment.confirmed} hint={`${d.fulfilment.inProcurement} in procurement`} />
              <Stat label="Partially delivered" value={d.fulfilment.partiallyDelivered} hint={`${d.fulfilment.deliveredNotClosed} delivered, not closed`} />
              <Stat label="Late deliveries" value={d.fulfilment.lateDeliveries} tone={d.fulfilment.lateDeliveries > 0 ? "bad" : "good"} hint="Past delivery date, not fully delivered" />
              <Stat label="Purchase orders" value={d.fulfilment.overduePurchaseOrders} tone={d.fulfilment.overduePurchaseOrders > 0 ? "warn" : undefined} hint={`overdue from suppliers · ${d.fulfilment.pendingApprovalPos} awaiting approval`} />
            </Group>

            {d.profitability && (
              <>
                <Group title="Profitability (orders in period)" href="/gifts/reports/profitability">
                  <Stat label="Order value" value={money(d.profitability.orderValue)} hint={`${d.profitability.orders} orders`} />
                  <Stat label="Estimated gross profit" value={money(d.profitability.estProfit)} />
                  <Stat label="Actual gross profit" value={money(d.profitability.grossProfit)} tone={d.profitability.grossProfit < 0 ? "bad" : "good"} hint={`On revenue ${money(d.profitability.revenue)}`} />
                  <Stat label="Contribution" value={money(d.profitability.contribution)} hint={`Variance ${money(d.profitability.variance)}`} />
                </Group>
                <div className="grid gap-4 lg:grid-cols-2">
                  <Panel title="Top customers by gross profit" flush>
                    <LineTable head={["Customer", "Orders", "Revenue", "Est. GP", "Actual GP"]}>
                      {d.profitability.byCustomer.length === 0 ? (
                        <tr>
                          <Td colSpan={5} className="text-ink-faint">No orders in this period.</Td>
                        </tr>
                      ) : (
                        d.profitability.byCustomer.map((c) => (
                          <tr key={c.name}>
                            <Td>{c.name}</Td>
                            <Td num>{c.orders}</Td>
                            <Td num>{money(c.revenue)}</Td>
                            <Td num>{money(c.estProfit)}</Td>
                            <Td num className={c.grossProfit < 0 ? "text-danger" : ""}>{money(c.grossProfit)}</Td>
                          </tr>
                        ))
                      )}
                    </LineTable>
                  </Panel>
                  <Panel title="Last 6 months (from the ledger)" flush>
                    <LineTable head={["Month", "Revenue", "Gross profit", "Margin"]}>
                      {d.profitability.trend.map((t) => (
                        <tr key={t.month}>
                          <Td>{month(t.month)}</Td>
                          <Td num>{money(t.revenue)}</Td>
                          <Td num className={t.grossProfit < 0 ? "text-danger" : ""}>{money(t.grossProfit)}</Td>
                          <Td num>{t.revenue ? pct((t.grossProfit / t.revenue) * 100) : "—"}</Td>
                        </tr>
                      ))}
                    </LineTable>
                  </Panel>
                </div>
              </>
            )}

            {d.finance && (
              <>
                <Group title="Finance" href="/finance/reports/receivables">
                  <Stat label="Cash and bank" value={money(d.finance.cash + d.finance.bank)} hint={`Cash ${money(d.finance.cash)} · bank ${money(d.finance.bank)}`} />
                  <Stat label="Receivables" value={money(d.finance.receivables)} tone={d.finance.overdueReceivables > 0 ? "warn" : undefined} hint={`${money(d.finance.overdueReceivables)} overdue`} />
                  <Stat label="Customer advances" value={money(d.finance.customerAdvances)} hint="Received, not yet applied" />
                  <Stat label="Payables" value={money(d.finance.payables)} hint={`${money(d.finance.overduePayables)} over 30 days`} />
                </Group>
                {d.finance.topDebtors.length > 0 && (
                  <Panel title="Largest receivables" flush>
                    <LineTable head={["Customer", "Outstanding", "Overdue"]}>
                      {d.finance.topDebtors.map((t) => (
                        <tr key={t.name}>
                          <Td>{t.name}</Td>
                          <Td num>{money(t.total)}</Td>
                          <Td num className={t.overdue > 0 ? "font-semibold text-danger" : "text-ink-faint"}>{money(t.overdue)}</Td>
                        </tr>
                      ))}
                    </LineTable>
                  </Panel>
                )}
              </>
            )}

            <Group title="Inventory" href="/inventory/stock">
              {d.inventory.stockValue !== null && <Stat label="Stock value" value={money(d.inventory.stockValue)} />}
              <Stat label="Units on hand" value={qty(d.inventory.unitsOnHand)} />
              <Stat label="Reserved for orders" value={qty(d.inventory.unitsReserved)} />
              <Stat label="Stock movements" value={d.inventory.movementsInPeriod} hint="In period" />
            </Group>
          </div>
        )}
      </Loaded>
    </PageContainer>
  );
}
