"use client";

import { AlarmClock, Boxes, CalendarClock, ChevronRight, CircleCheck, FileClock, HandCoins, PackageCheck, PhoneCall, Plus, ReceiptText, RefreshCw, ShoppingCart, Stamp, Truck, UserPlus } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Departments } from "@/components/dashboard/departments";
import { monthDates, PERIODS, useDashboardFilters } from "@/components/dashboard/filters";
import { TileRecords } from "@/components/dashboard/records";
import { TrendChart } from "@/components/dashboard/trend-chart";
import { LineTable, Loaded, money, Panel, qty, Stat, Td, useApi } from "@/components/erp/kit";
import { options, useLookups } from "@/components/erp/lookups";
import { BusinessNotReady } from "@/components/layout/business-not-ready";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button, buttonClasses } from "@/components/ui/button";
import { SearchSelectField, TextField } from "@/components/ui/form-field";
import { useSession } from "@/lib/auth/session";
import { businessInfo } from "@/lib/business";
import { cn } from "@/lib/cn";
import type { Permission } from "@/lib/permissions";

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
  fulfilment: { withRfq: number; direct: number; toRelease: number; confirmed: number; inProcurement: number; partiallyDelivered: number; deliveredNotClosed: number; lateDeliveries: number; overduePurchaseOrders: number; pendingApprovalPos: number };
  reminders: Record<"deliveries" | "bills" | "payments" | "followUps", { count: number; late: number }>;
  profitability: null | {
    orders: number;
    orderValue: number;
    estProfit: number;
    revenue: number;
    grossProfit: number;
    contribution: number;
    variance: number;
    byCustomer: { id: string; name: string; estProfit: number; grossProfit: number; revenue: number; orders: number }[];
    trend: { month: string; revenue: number; grossProfit: number }[];
  };
  finance: null | { cash: number; bank: number; receivables: number; overdueReceivables: number; customerAdvances: number; payables: number; overduePayables: number; topDebtors: { id: string; name: string; total: number; overdue: number }[] };
  inventory: { stockValue: number | null; unitsOnHand: number; unitsReserved: number; movementsInPeriod: number };
}

function Group({ title, children, href, link = "View all", className }: { title: string; children: ReactNode; href?: string; link?: string; className?: string }) {
  return (
    <section className="flex flex-col gap-2" aria-label={title}>
      <h2 className="flex items-center justify-between text-base font-semibold text-ink">
        {title}
        {href && (
          <Link href={href} className="text-[13px] font-medium text-accent-strong hover:underline dark:text-accent">
            {link}
          </Link>
        )}
      </h2>
      <div className={cn("grid gap-3 sm:grid-cols-2 lg:grid-cols-4", className)}>{children}</div>
    </section>
  );
}

function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

/** Shortcuts to the everyday jobs of the signed-in person. */
function QuickActions() {
  const { can } = useSession();
  const all: { label: string; href: string; icon: ReactNode; permission: Permission }[] = [
    { label: "New inquiry (RFQ)", href: "/gifts/inquiries/new", icon: <Plus />, permission: "gifts:create" },
    { label: "Order without RFQ", href: "/gifts/orders/new", icon: <PackageCheck />, permission: "gifts:create" },
    { label: "New customer", href: "/masters/customers/new", icon: <UserPlus />, permission: "masters:create" },
    { label: "Purchase orders", href: "/purchase/orders", icon: <ShoppingCart />, permission: "purchase:create" },
    { label: "Customer payments", href: "/finance/receipts", icon: <HandCoins />, permission: "finance:create" },
    { label: "Check stock", href: "/inventory/stock", icon: <Boxes />, permission: "inventory:view" },
  ];
  const mine = all.filter((a) => can(a.permission));
  if (mine.length === 0) return null;
  return (
    <nav aria-label="Quick actions" className="mb-4 flex flex-wrap gap-2">
      {mine.map((a, i) => (
        <Link key={a.href} href={a.href} className={buttonClasses(a.permission === "gifts:create" || i === 0 ? "primary" : "secondary")}>
          {a.icon}
          {a.label}
        </Link>
      ))}
    </nav>
  );
}

/** Everything waiting for someone, most urgent first; lines with nothing to do are left out. */
function Attention({ d }: { d: Dashboard }) {
  const { can } = useSession();
  const r = d.reminders;
  const approvals = d.pipeline.pendingApproval + d.fulfilment.pendingApprovalPos;
  const s = (n: number) => (n === 1 ? "" : "s");
  const rows: { icon: ReactNode; count: number; late: number; text: string; href: string; show?: boolean }[] = [
    { icon: <Truck />, count: r.deliveries.count, late: r.deliveries.late, text: `order${s(r.deliveries.count)} to deliver`, href: "/gifts/reminders" },
    { icon: <HandCoins />, count: r.payments.count, late: r.payments.late, text: `customer payment${s(r.payments.count)} to collect`, href: "/gifts/reminders" },
    { icon: <ReceiptText />, count: r.bills.count, late: r.bills.late, text: `bill${s(r.bills.count)} to submit`, href: "/gifts/reminders" },
    { icon: <PhoneCall />, count: r.followUps.count, late: r.followUps.late, text: `customer${s(r.followUps.count)} to follow up`, href: "/gifts/reminders" },
    { icon: <FileClock />, count: d.pipeline.quotesOverdue, late: d.pipeline.quotesOverdue, text: `quotation${s(d.pipeline.quotesOverdue)} to give`, href: "/gifts/reminders" },
    { icon: <CalendarClock />, count: d.fulfilment.overduePurchaseOrders, late: d.fulfilment.overduePurchaseOrders, text: `supplier order${s(d.fulfilment.overduePurchaseOrders)} not arrived`, href: "/purchase/orders", show: can("purchase:view") },
    { icon: <Stamp />, count: approvals, late: 0, text: `approval${s(approvals)} waiting`, href: "/approvals" },
  ];
  const open = rows.filter((x) => x.count > 0 && x.show !== false).sort((a, b) => Number(b.late > 0) - Number(a.late > 0));
  return (
    <section aria-label="Needs attention" className="rounded border border-line bg-surface shadow-xs">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-4 py-3">
        <AlarmClock aria-hidden="true" className="size-4.5 text-accent-strong dark:text-accent" />
        <h2 className="text-base font-semibold text-ink">What needs attention</h2>
        <span className="text-xs text-ink-faint">Late now or due in the next 7 days</span>
      </header>
      {open.length === 0 ? (
        <p className="flex items-center gap-2 px-4 py-5 text-sm text-ink-muted">
          <CircleCheck aria-hidden="true" className="size-5 text-success" />
          Nothing is late or due this week.
        </p>
      ) : (
        <ul className="grid gap-px bg-line sm:grid-cols-2 xl:grid-cols-3">
          {open.map((x) => (
            <li key={x.text} className="bg-surface">
              <Link href={x.href} className="group flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-control focus-visible:outline-2 focus-visible:-outline-offset-2">
                <span aria-hidden="true" className={cn("[&_svg]:size-5", x.late > 0 ? "text-danger" : "text-ink-faint")}>{x.icon}</span>
                <span className="min-w-0 flex-1 text-sm text-ink">
                  <span className="font-semibold tabular-nums">{x.count}</span> {x.text}
                </span>
                {x.late > 0 && <span className="rounded bg-danger/10 px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-danger">{x.late} late</span>}
                <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-ink-faint" />
              </Link>
            </li>
          ))}
          {/* Fills the last row, so no grey gap shows. */}
          {open.length % 2 === 1 && <li aria-hidden="true" className={cn("hidden bg-surface sm:block", open.length % 3 === 0 && "xl:hidden", open.length % 3 === 1 && "xl:col-span-2")} />}
          {open.length % 2 === 0 && open.length % 3 !== 0 && <li aria-hidden="true" className={cn("hidden bg-surface xl:block", open.length % 3 === 1 && "xl:col-span-2")} />}
        </ul>
      )}
    </section>
  );
}

/** A name in a table that narrows the whole dashboard to it, or widens it again. */
function FilterName({ name, on, onClick }: { name: string; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      title={on ? "Show everyone again" : `Show only ${name}`}
      onClick={onClick}
      className={cn("cursor-pointer rounded-sm text-left text-accent-strong hover:underline focus-visible:outline-2 dark:text-accent", on && "font-semibold")}
    >
      {name}
    </button>
  );
}

/** The dashboard of the business picked in the navbar. */
export default function DashboardPage() {
  const { business } = useSession();
  return businessInfo(business).ready ? <GiftsDashboard /> : <BusinessNotReady />;
}

function GiftsDashboard() {
  const { user, can } = useSession();
  const lookups = useLookups();
  const [f, setF] = useDashboardFilters();
  const state = useApi<Dashboard>(`/api/dashboard?from=${f.from}&to=${f.to}&customerId=${f.customerId}&ownerId=${f.ownerId}&trendTo=${f.trendTo}`);
  // While other filters load, the last figures stay on screen, dimmed.
  const [held, setHeld] = useState<Dashboard>();
  if (state.data && state.data !== held) setHeld(state.data);
  const data = state.data ?? (state.error ? undefined : held);
  const filtered = f.period !== "year" || !!f.customerId || !!f.ownerId;
  const wholeMonth = f.period === "custom" && f.from.slice(0, 7) === f.to.slice(0, 7) && monthDates(f.from.slice(0, 7)).from === f.from && monthDates(f.from.slice(0, 7)).to === f.to ? f.from.slice(0, 7) : "";

  /** Makes a tile open the list of its records below it; an empty tile has nothing to open. */
  const opens = (show: string, count: number) => {
    const active = f.show === show;
    return can("gifts:view") && (count > 0 || active) ? { active, onClick: () => setF({ show: active ? "" : show }) } : {};
  };
  const close = () => setF({ show: "" });
  const pickMonth = (m: string) => (wholeMonth === m ? setF({ period: "year" }) : setF({ period: "custom", ...monthDates(m), trendTo: f.trendTo || f.to }));

  return (
    <PageContainer>
      <PageHead title={`${greeting()}, ${user?.name ?? ""}`} subtitle="Corporate Gifts at a glance" />
      <QuickActions />
      <Departments />
      <div className="mb-4 flex flex-wrap items-end gap-3 rounded border border-line bg-surface p-3 shadow-xs">
        <div className="flex flex-col gap-1">
          <span id="period-label" className="text-xs font-medium text-ink-muted">Period</span>
          <div role="group" aria-labelledby="period-label" className="flex flex-wrap gap-1.5">
            {PERIODS.map((p) => (
              <button
                key={p.value}
                type="button"
                aria-pressed={f.period === p.value}
                onClick={() => setF({ period: p.value })}
                className={cn(
                  "h-9 cursor-pointer rounded border px-3 text-[13px] font-medium whitespace-nowrap transition-colors focus-visible:outline-2",
                  f.period === p.value ? "border-accent-strong bg-accent-soft text-accent-strong dark:text-accent" : "border-line-strong text-ink-muted hover:bg-control",
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
        {f.period === "custom" && (
          <>
            <TextField label="From" type="date" value={f.from} onChange={(e) => e.target.value && setF({ from: e.target.value })} className="w-40" />
            <TextField label="To" type="date" value={f.to} onChange={(e) => e.target.value && setF({ to: e.target.value })} className="w-40" />
          </>
        )}
        <SearchSelectField label="Customer" value={f.customerId} options={[{ value: "", label: "All customers" }, ...options(lookups?.customers)]} onChange={(e) => setF({ customerId: e.target.value })} className="w-52" />
        <SearchSelectField label="Employee" value={f.ownerId} options={[{ value: "", label: "Everyone" }, ...options(lookups?.users)]} onChange={(e) => setF({ ownerId: e.target.value })} className="w-48" />
        <div className="flex gap-2 sm:ml-auto">
          {filtered && <Button onClick={() => setF({ period: "year", customerId: "", ownerId: "" })}>Clear filters</Button>}
          <Button onClick={state.reload} disabled={state.loading} aria-label="Refresh" title="Refresh" className="w-9 px-0 max-sm:w-10">
            <RefreshCw aria-hidden="true" className={cn(state.loading && "animate-spin")} />
          </Button>
        </div>
      </div>
      <Loaded state={{ ...state, data }}>
        {(d) => (
          <div aria-busy={state.loading} className={cn("flex flex-col gap-6 transition-opacity", !state.data && "opacity-60")}>
            <Attention d={d} />

            <Group title="Customer inquiries in this period" href="/gifts/reports/inquiries" link="See results" className="lg:grid-cols-5">
              <Stat label="Received" value={d.pipeline.received} {...opens("received", d.pipeline.received)} />
              <Stat label="Not quoted yet" value={d.pipeline.pending} tone={d.pipeline.pending > 0 ? "warn" : undefined} {...opens("pending", d.pipeline.pending)} />
              <Stat label="Quoted" value={d.pipeline.submitted} hint="Waiting for the customer" {...opens("quoted", d.pipeline.submitted)} />
              <Stat label="Won" value={d.pipeline.won} tone={d.pipeline.won > 0 ? "good" : undefined} {...opens("won", d.pipeline.won)} />
              <Stat label="Lost" value={d.pipeline.lost} tone={d.pipeline.lost > 0 ? "bad" : undefined} {...opens("lost", d.pipeline.lost)} />
            </Group>
            {f.show !== "open" && <TileRecords f={f} of="inquiries" onClose={close} />}

            <Panel title="Inquiries by employee" flush>
              <LineTable head={["Employee", "Received", "Pending", "Submitted", "Won", "Lost", "Win rate"]}>
                {d.pipeline.byEmployee.length === 0 ? (
                  <tr>
                    <Td colSpan={7} className="text-ink-faint">No inquiries in this period.</Td>
                  </tr>
                ) : (
                  d.pipeline.byEmployee.map((e) => (
                    <tr key={e.id}>
                      <Td>{e.id ? <FilterName name={e.name} on={f.ownerId === e.id} onClick={() => setF({ ownerId: f.ownerId === e.id ? "" : e.id })} /> : e.name}</Td>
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

            <Group title="Sales now" href="/gifts/quotations" className="lg:grid-cols-3">
              <Stat label="Open inquiries" value={d.pipeline.openInquiries} hint="Not quoted yet or quoted, any date" {...opens("open", d.pipeline.openInquiries)} />
              <Stat href="/gifts/quotations" label="Open quotations" value={money(d.pipeline.openQuotationValue)} hint={`${d.pipeline.openQuotations} quotations · ${d.pipeline.pendingApproval} awaiting approval`} tone={d.pipeline.pendingApproval > 0 ? "warn" : undefined} />
              <Stat label="Win rate" value={d.pipeline.conversionRate === null ? "—" : `${d.pipeline.conversionRate}%`} hint="Won out of all decided inquiries in this period" />
            </Group>
            {f.show === "open" && <TileRecords f={f} of="inquiries" onClose={close} />}

            <Group title="Orders now" href="/gifts/orders" className="lg:grid-cols-4">
              <Stat label="With RFQ" value={d.fulfilment.withRfq} hint="Open orders from a quotation" {...opens("withRfq", d.fulfilment.withRfq)} />
              <Stat label="Without RFQ" value={d.fulfilment.direct} hint="Open orders confirmed directly" {...opens("direct", d.fulfilment.direct)} />
              <Stat label="To release" value={d.fulfilment.toRelease} tone={d.fulfilment.toRelease > 0 ? "warn" : undefined} hint="Work starts after the release" {...opens("release", d.fulfilment.toRelease)} />
              <Stat label="Confirmed" value={d.fulfilment.confirmed} {...opens("confirmed", d.fulfilment.confirmed)} />
              <Stat label="Being purchased" value={d.fulfilment.inProcurement} {...opens("purchasing", d.fulfilment.inProcurement)} />
              <Stat label="Partly delivered" value={d.fulfilment.partiallyDelivered} {...opens("partly", d.fulfilment.partiallyDelivered)} />
              <Stat label="Delivered, not closed" value={d.fulfilment.deliveredNotClosed} {...opens("delivered", d.fulfilment.deliveredNotClosed)} />
              <Stat label="Late deliveries" value={d.fulfilment.lateDeliveries} tone={d.fulfilment.lateDeliveries > 0 ? "bad" : "good"} hint="Past the delivery date" {...opens("late", d.fulfilment.lateDeliveries)} />
            </Group>
            <TileRecords f={f} of="orders" onClose={close} />

            {d.profitability && (
              <>
                <Group title="Profit on orders in this period" href="/gifts/reports/profitability">
                  <Stat label="Order value" value={money(d.profitability.orderValue)} hint={`${d.profitability.orders} orders`} />
                  <Stat label="Expected profit" value={money(d.profitability.estProfit)} hint="As quoted, before other costs" />
                  <Stat label="Profit so far" value={money(d.profitability.grossProfit)} tone={d.profitability.grossProfit < 0 ? "bad" : "good"} hint={`On ${money(d.profitability.revenue)} billed`} />
                  <Stat label="After samples and other costs" value={money(d.profitability.contribution)} hint={`${money(d.profitability.variance)} against the estimate`} />
                </Group>
                <div className="grid gap-4 lg:grid-cols-2">
                  <Panel title="Most profitable customers" flush>
                    <LineTable head={["Customer", "Orders", "Revenue", "Expected profit", "Profit so far"]}>
                      {d.profitability.byCustomer.length === 0 ? (
                        <tr>
                          <Td colSpan={5} className="text-ink-faint">No orders in this period.</Td>
                        </tr>
                      ) : (
                        d.profitability.byCustomer.map((c) => (
                          <tr key={c.id}>
                            <Td><FilterName name={c.name} on={f.customerId === c.id} onClick={() => setF({ customerId: f.customerId === c.id ? "" : c.id })} /></Td>
                            <Td num>{c.orders}</Td>
                            <Td num>{money(c.revenue)}</Td>
                            <Td num>{money(c.estProfit)}</Td>
                            <Td num className={c.grossProfit < 0 ? "text-danger" : ""}>{money(c.grossProfit)}</Td>
                          </tr>
                        ))
                      )}
                    </LineTable>
                  </Panel>
                  <TrendChart months={d.profitability.trend} selected={wholeMonth} onPick={pickMonth} />
                </div>
              </>
            )}

            {d.finance && (
              <>
                <Group title="Money now" href="/finance/reports/receivables">
                  <Stat label="Cash and bank" value={money(d.finance.cash + d.finance.bank)} hint={`Cash ${money(d.finance.cash)} · bank ${money(d.finance.bank)}`} />
                  <Stat href="/finance/reports/receivables" label="Customers owe us" value={money(d.finance.receivables)} tone={d.finance.overdueReceivables > 0 ? "warn" : undefined} hint={`${money(d.finance.overdueReceivables)} overdue`} />
                  <Stat label="Customer advances" value={money(d.finance.customerAdvances)} hint="Received, not yet applied" />
                  <Stat href="/finance/reports/payables" label="We owe suppliers" value={money(d.finance.payables)} hint={`${money(d.finance.overduePayables)} over 30 days`} />
                </Group>
                {d.finance.topDebtors.length > 0 && (
                  <Panel title="Customers who owe the most" flush>
                    <LineTable head={["Customer", "Outstanding", "Overdue"]}>
                      {d.finance.topDebtors.map((t) => (
                        <tr key={t.id}>
                          <Td>{can("masters:view") ? <Link href={`/masters/customers/${t.id}`} className="rounded-sm text-accent-strong hover:underline focus-visible:outline-2 dark:text-accent">{t.name}</Link> : t.name}</Td>
                          <Td num>{money(t.total)}</Td>
                          <Td num className={t.overdue > 0 ? "font-semibold text-danger" : "text-ink-faint"}>{money(t.overdue)}</Td>
                        </tr>
                      ))}
                    </LineTable>
                  </Panel>
                )}
              </>
            )}

            <Group title="Stock now" href="/inventory/stock">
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
