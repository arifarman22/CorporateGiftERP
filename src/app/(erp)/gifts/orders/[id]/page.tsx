"use client";

import { AlertTriangle, Archive, Ban, Banknote, Boxes, ChevronDown, FileText, LockOpen, PackageCheck, Pencil, Plus, RotateCcw, ShoppingBag, Truck } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { ReasonDialog } from "@/components/erp/reason-dialog";
import { Activities, Attachments } from "@/components/erp/record-extras";
import { date, Facts, humanize, LineTable, Loaded, money, Panel, pct, post, Profit, qty, Stat, Status, Td, useAction, useApi } from "@/components/erp/kit";
import { paymentLabel } from "@/components/gifts/payment";
import { AdvanceDialog, DeliveryDialog, ExpenseDialog, InvoiceDialog, OrderDetailsDialog, PurchaseDialog, ReserveDialog, type OrderLine } from "@/components/gifts/order-dialogs";
import { Journey } from "@/components/gifts/journey";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button, buttonClasses } from "@/components/ui/button";
import { DropdownMenu, type MenuItem } from "@/components/ui/dropdown-menu";
import { Tabs } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/lib/auth/session";
import { cn } from "@/lib/cn";
import { costTypeLabel } from "@/lib/cost-types";
import { formatDateTime } from "@/lib/format";
import type { Permission } from "@/lib/permissions";

interface ProfitLine {
  orderItemId: string;
  description: string;
  estRevenue: number;
  estCost: number;
  estProfit: number;
  revenue: number;
  goodsCost: number;
  directCost: number;
  cogs: number;
  grossProfit: number;
  grossMarginPct: number;
  otherCost: number;
  contribution: number;
  /** Share of rent, salary and bills. */
  overhead: number;
  netProfit: number;
}
interface Order {
  id: string;
  no: string;
  date: string;
  status: string;
  statusReason: string | null;
  releasedAt: string | null;
  releasedBy: string | null;
  ownerId: string | null;
  ownerName: string | null;
  customerPoNo: string | null;
  customerPoDate: string | null;
  deliveryDate: string | null;
  billSubmissionDate: string | null;
  creditDays: number;
  deliveryAddress: string | null;
  paymentTerms: string | null;
  vatPct: number;
  notes: string | null;
  customer: { id: string; code: string; name: string; creditDays: number; phone: string | null };
  company: { id: string; code: string; name: string };
  inquiry: { id: string; no: string } | null;
  quotation: { id: string; no: string; revision: number } | null;
  items: OrderLine[];
  purchaseOrders?: { id: string; no: string; date: string; status: string; supplier: { name: string }; total: number; received: number; paid: number; due: number }[];
  expenses?: { id: string; no: string; date: string; type: string; isDirect: boolean; description: string | null; amount: number; product: { name: string; unit: string } | null; warehouse: { name: string } | null; boughtQty: number; boughtAmount: number; usedQty: number; paidFrom: string; supplier: { name: string } | null; account: { name: string } | null; orderItem: { description: string } | null; allocationBasis: string; cancelledAt: string | null; cancelReason: string | null }[];
  deliveries: { id: string; no: string; date: string; warehouse: { name: string }; qty: number; receivedBy: string | null; proofs: number }[];
  advances: { id: string; no: string; date: string; amount: number; method: string; account: { name: string } | null; reference: string | null; applied: number; unapplied: number }[];
  invoices: { id: string; no: string; date: string; dueDate: string | null; status: string; discount: number; total: number; paid: number; credited: number; outstanding: number; billNo: string | null; billSubmittedAt: string | null }[];
  creditNotes: { id: string; no: string; date: string; total: number; reason: string; invoice: { no: string } }[];
  totals: { subtotal: number; discount: number; net: number; vat: number; total: number };
  /** Costs on top of the supplier's price the order was priced with, and what was recorded of them. */
  importPlan?: { id: string; label: string; type: string; planned: number; recorded: number }[];
  billing: { invoicedTotal: number; received: number; credited: number; outstanding: number; advance: number; toPay: number; paymentStatus: string; paidPct: number };
  expected: { vat: number; ait: number; aitPct: number; amount: number; date: string | null };
  profit?: { items: (ProfitLine & { soldQty: number; fullUnitCost: number | null })[]; order: ProfitLine & { estMarginPct: number; sampleCost: number; variance: number } };
  closeChecks?: string[];
  approvals: { id: string; action: string; decision: string; reason: string | null; userName: string; at: string }[];
}

const OPEN = ["CONFIRMED", "IN_PROCUREMENT", "PARTIALLY_DELIVERED", "DELIVERED"];
type Tab = "lines" | "purchasing" | "deliveries" | "billing" | "profit" | "notes";
type DialogName = null | "release" | "advance" | "details" | "purchase" | "reserve" | "deliver" | "invoice" | "expense" | "close" | "cancel" | "reopen";

export default function OrderPage() {
  const { id } = useParams<{ id: string }>();
  const state = useApi<Order>(`/api/gifts/orders/${id}`);
  return <Loaded state={state}>{(o) => <OrderView order={o} reload={state.reload} />}</Loaded>;
}

function OrderView({ order: o, reload }: { order: Order; reload: () => void }) {
  const { can } = useSession();
  const router = useRouter();
  const { pending, act } = useAction();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("lines");
  const [dialog, setDialog] = useState<DialogName>(null);
  /** The planned cost the cost dialog was opened for. */
  const [preset, setPreset] = useState<{ type: string; amount: number }>();
  const addCost = can("purchase:create") && OPEN.includes(o.status) && !!o.releasedAt ? (cost?: { type: string; amount: number }) => { setPreset(cost); setDialog("expense"); } : undefined;
  const open = OPEN.includes(o.status);
  const released = !!o.releasedAt;
  const seesProfit = can("profit:view") && !!o.profit;
  const done = (saved?: boolean | string) => {
    setDialog(null);
    if (saved) reload();
  };
  const status = (s: "CLOSED" | "CANCELLED" | "REOPEN", reason?: string) => act("status", () => post(`/api/gifts/orders/${o.id}/status`, { status: s, reason: reason || null }), s === "REOPEN" ? "Order reopened" : `Order ${s.toLowerCase()}`).then(reload);

  const more: MenuItem[] = [
    ...(can("finance:view") ? [{ label: "Full report of this order", icon: <FileText aria-hidden="true" />, onSelect: () => router.push(`/finance/reports/order?orderId=${o.id}`) }] : []),
    ...(can("gifts:edit") ? [{ label: "Edit order details", icon: <Pencil aria-hidden="true" />, onSelect: () => setDialog("details") }] : []),
    ...(can("gifts:approve")
      ? [
          { label: "Close order", icon: <Archive aria-hidden="true" />, onSelect: () => setDialog("close") },
          { label: "Cancel order", icon: <Ban aria-hidden="true" />, danger: true, onSelect: () => setDialog("cancel") },
        ]
      : []),
  ];
  const progress = progressOf(o);
  const next = open ? nextStep(o, progress) : null;

  const tabs: { id: Tab; label: string; badge?: number }[] = [
    { id: "lines", label: "Lines" },
    // Buying starts when a manager confirmed (released) the order.
    ...(o.purchaseOrders && (released || o.purchaseOrders.length > 0) ? [{ id: "purchasing" as const, label: "Purchasing", badge: o.purchaseOrders.length }] : []),
    { id: "deliveries", label: "Deliveries", badge: o.deliveries.length },
    { id: "billing", label: "Billing", badge: o.invoices.length },
    ...(seesProfit ? [{ id: "profit" as const, label: "Costs and profit" }] : []),
    { id: "notes", label: "Notes and files" },
  ];

  return (
    <PageContainer>
      <PageHead
        title={o.no}
        indicator={<>{open && !released ? <Status status="PENDING_APPROVAL" label="Waiting for release" /> : <Status status={o.status} />}{o.status !== "CANCELLED" && <Status status={o.billing.paymentStatus} label={paymentLabel(o.billing)} />}</>}
        subtitle={`${o.customer.name}${o.customerPoNo ? ` · Customer PO ${o.customerPoNo}` : ""}`}
        actions={
          open ? (
            <>
              {!released && can("gifts:approve") && (
                <Button variant="primary" onClick={() => setDialog("release")}>
                  <LockOpen aria-hidden="true" className="size-3.5" />
                  Release
                </Button>
              )}
              {o.billing.toPay > 0 && can("finance:create") && (
                <Button onClick={() => setDialog("advance")}>
                  <Banknote aria-hidden="true" className="size-3.5" />
                  Receive advance
                </Button>
              )}
              {released && can("purchase:create") && (
                <Button onClick={() => setDialog("purchase")}>
                  <ShoppingBag aria-hidden="true" className="size-3.5" />
                  Purchase
                </Button>
              )}
              {released && can("inventory:edit") && (
                <Button onClick={() => setDialog("reserve")}>
                  <Boxes aria-hidden="true" className="size-3.5" />
                  Reserve stock
                </Button>
              )}
              {released && can("inventory:create") && (
                <Button onClick={() => setDialog("deliver")}>
                  <Truck aria-hidden="true" className="size-3.5" />
                  Deliver
                </Button>
              )}
              {released && can("finance:create") && (
                <Button onClick={() => setDialog("invoice")}>
                  <FileText aria-hidden="true" className="size-3.5" />
                  Invoice
                </Button>
              )}
              {more.length > 0 && (
                <DropdownMenu
                  items={more}
                  trigger={
                    <>
                      More
                      <ChevronDown aria-hidden="true" />
                    </>
                  }
                />
              )}
            </>
          ) : (
            o.status === "CLOSED" &&
            can("gifts:approve") && (
              <Button loading={pending === "status"} onClick={() => setDialog("reopen")}>
                <RotateCcw aria-hidden="true" className="size-3.5" />
                Reopen
              </Button>
            )
          )
        }
      />

      <div className="flex flex-col gap-4">
        {o.status !== "CANCELLED" && (
          <Journey
            steps={progress.steps}
            next={next?.text}
            action={
              next?.dialog && can(next.permission) ? (
                <Button variant="primary" onClick={() => setDialog(next.dialog!)}>
                  {next.label}
                </Button>
              ) : next?.href && can(next.permission) ? (
                <Link href={next.href} className={buttonClasses("primary")}>
                  {next.label}
                </Link>
              ) : undefined
            }
          />
        )}
        {o.statusReason && !open && <p className="rounded border border-line bg-control px-3 py-2 text-[13px] text-ink-muted">{humanStatus(o.status)}: {o.statusReason}</p>}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Order value" value={money(o.totals.total)} hint={o.totals.vat ? `incl. VAT ${money(o.totals.vat)}` : undefined} />
          <Stat label="Invoiced" value={money(o.billing.invoicedTotal)} hint={`${pct(o.totals.total ? (o.billing.invoicedTotal / o.totals.total) * 100 : 0)} of order`} />
          <Stat label="Receivable" value={money(o.billing.outstanding)} tone={o.billing.outstanding > 0 ? "warn" : undefined} hint={`Received ${money(o.billing.received)}${o.billing.advance > 0 ? ` · advance ${money(o.billing.advance)}` : ""}`} />
          {seesProfit ? (
            <Stat label="Gross profit (actual)" value={money(o.profit!.order.grossProfit)} tone={o.profit!.order.grossProfit < 0 ? "bad" : "good"} hint={`Estimate ${money(o.profit!.order.estProfit)} · ${pct(o.profit!.order.estMarginPct)}`} />
          ) : (
            <Stat label="Delivery by" value={o.deliveryDate ? date(o.deliveryDate) : "—"} />
          )}
        </div>

        {open && (o.closeChecks?.length ?? 0) > 0 && (
          <details className="rounded border border-warning/30 bg-warning/10 px-3 py-2 text-[13px] text-warning">
            <summary className="flex cursor-pointer items-center gap-2 font-medium">
              <AlertTriangle aria-hidden="true" className="size-4" />
              {o.closeChecks!.length} open point{o.closeChecks!.length === 1 ? "" : "s"} before this order can close
            </summary>
            <ul className="mt-2 list-disc pl-6">
              {o.closeChecks!.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </details>
        )}

        <Panel>
          <Facts
            items={[
              ["Customer", <Link key="c" href={`/masters/customers/${o.customer.id}`} className="text-accent-strong hover:underline">{o.customer.name}</Link>],
              ["Ordered By", o.company.name],
              ["Order date", date(o.date)],
              ["Assigned employee", o.ownerName],
              ["Released", o.releasedAt ? `${date(o.releasedAt)} · ${o.releasedBy}` : "Not yet"],
              ["VAT", `${o.vatPct}%`],
              ["AIT", `${o.expected.aitPct}%`],
              ["Customer PO", o.customerPoNo && `${o.customerPoNo}${o.customerPoDate ? ` · ${date(o.customerPoDate)}` : ""}`],
              ["Delivery by", o.deliveryDate ? date(o.deliveryDate) : null],
              ["Submit bill on", o.billSubmissionDate ? date(o.billSubmissionDate) : null],
              ["Credit", `${o.creditDays} days`],
              ["Payment expected by", o.expected.date ? date(o.expected.date) : null],
              ["Expected after tax kept back", <span key="e">{money(o.expected.amount)}<span className="block text-xs text-ink-faint">Without VAT {money(o.expected.vat)} and {o.expected.aitPct}% AIT {money(o.expected.ait)}</span></span>],
              ["Payment terms", o.paymentTerms],
              ["Quotation", !o.quotation ? "Without RFQ (direct order)" : <Link key="q" href={`/gifts/quotations/${o.quotation.id}`} className="text-accent-strong hover:underline">{o.quotation.no} rev {o.quotation.revision}</Link>],
              ["Inquiry", o.inquiry && <Link key="i" href={`/gifts/inquiries/${o.inquiry.id}`} className="text-accent-strong hover:underline">{o.inquiry.no}</Link>],
              ["Deliver to", o.deliveryAddress],
              ["Notes", o.notes],
            ]}
          />
        </Panel>

        <Tabs tabs={tabs} value={tab} onChange={setTab} label="Order sections">
          {tab === "lines" && <LinesTab order={o} />}
          {tab === "purchasing" && <PurchasingTab order={o} reload={reload} onExpense={addCost} />}
          {tab === "deliveries" && <DeliveriesTab order={o} />}
          {tab === "billing" && <BillingTab order={o} />}
          {tab === "profit" && seesProfit && <ProfitTab order={o} reload={reload} onExpense={addCost} />}
          {tab === "notes" && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Activities entityType="GIFT_ORDER" entityId={o.id} />
              <Attachments entityType="GIFT_ORDER" entityId={o.id} />
              {o.approvals.length > 0 && (
                <Panel title="Decisions" className="lg:col-span-2">
                  <ol className="flex flex-col gap-1.5 text-[13px]">
                    {o.approvals.map((a) => (
                      <li key={a.id}>
                        <span className="font-medium">{a.userName}</span> {a.decision.toLowerCase()} {a.action.toLowerCase().replace(/_/g, " ")} · <span className="text-ink-faint">{formatDateTime(a.at)}</span>
                        {a.reason && <span className="block text-ink-muted">“{a.reason}”</span>}
                      </li>
                    ))}
                  </ol>
                </Panel>
              )}
            </div>
          )}
        </Tabs>
      </div>

      {dialog === "release" && <ReasonDialog title={`Release ${o.no}`} label="Note for the team. Buying, delivery and billing can start after the release." optional confirm="Release order" tone="primary" onClose={(note) => { setDialog(null); if (note !== undefined) void act("release", () => post<{ drafted: string[] }>(`/api/gifts/orders/${o.id}/release`, { note: note || null }), "Order released").then((r) => { if (r?.drafted.length) toast.success(`Purchase orders made: ${r.drafted.join(", ")}. Purchasing checks and releases them.`); reload(); }); }} />}
      {dialog === "advance" && <AdvanceDialog orderId={o.id} toPay={o.billing.toPay} onClose={done} />}
      {dialog === "details" && <OrderDetailsDialog order={o} onClose={done} />}
      {dialog === "purchase" && <PurchaseDialog orderId={o.id} lines={o.items} onClose={done} />}
      {dialog === "reserve" && <ReserveDialog orderId={o.id} lines={o.items} onClose={done} />}
      {dialog === "expense" && <ExpenseDialog orderId={o.id} lines={o.items} used={o.expenses ?? []} preset={preset} onClose={done} />}
      {dialog === "deliver" && <DeliveryDialog orderId={o.id} lines={o.items} address={o.deliveryAddress} onClose={(id) => { done(id); if (id) router.push(`/gifts/deliveries/${id}`); }} />}
      {dialog === "invoice" && <InvoiceDialog orderId={o.id} lines={o.items} creditDays={o.creditDays} advance={o.billing.advance} vatPct={o.vatPct} orderDiscount={o.totals.discount} discountGiven={o.invoices.filter((i) => i.status !== "CANCELLED").reduce((t, i) => t + i.discount, 0)} onClose={(id) => { done(id); if (id) router.push(`/gifts/invoices/${id}`); }} />}
      {dialog === "close" && (
        <ReasonDialog
          title="Close order"
          label={(o.closeChecks?.length ?? 0) > 0 ? "Open points remain. Why close now?" : "Closing note"}
          optional={(o.closeChecks?.length ?? 0) === 0}
          confirm="Close order"
          tone="primary"
          onClose={(reason) => { setDialog(null); if (reason !== undefined) void status("CLOSED", reason); }}
        />
      )}
      {dialog === "cancel" && <ReasonDialog title="Cancel order" label="Why is the order cancelled?" confirm="Cancel order" onClose={(reason) => { setDialog(null); if (reason) void status("CANCELLED", reason); }} />}
      {dialog === "reopen" && <ReasonDialog title="Reopen order" label="Why reopen?" confirm="Reopen" tone="primary" onClose={(reason) => { setDialog(null); if (reason) void status("REOPEN", reason); }} />}
    </PageContainer>
  );
}

/** How far the order is, counted in pieces over all lines. */
function progressOf(o: Order) {
  const sum = (of: (l: OrderLine) => number) => o.items.reduce((t, l) => t + of(l), 0);
  const ordered = sum((l) => l.orderedQty);
  const delivered = sum((l) => l.deliveredQty);
  const reserved = sum((l) => l.reservedQty);
  const invoiced = sum((l) => l.invoicedQty);
  const ready = sum((l) => Math.min(l.orderedQty, l.reservedQty + l.deliveredQty));
  const full = (n: number) => n + 1e-9 >= ordered;
  const of = (n: number) => (full(n) ? undefined : `${qty(n)} of ${qty(ordered)}`);
  const paid = o.billing.paymentStatus === "PAID";
  const bills = o.invoices.filter((i) => i.status !== "CANCELLED");
  // A paid invoice needs no bill any more.
  const toSubmit = bills.filter((i) => !i.billSubmittedAt && i.outstanding > 0);
  const steps = [
    { label: "Order confirmed", done: true, detail: date(o.date) },
    { label: "Released", done: !!o.releasedAt, detail: o.releasedBy ?? undefined },
    { label: "Goods ready", done: full(ready), detail: of(ready) },
    { label: "Delivered", done: full(delivered), detail: of(delivered) },
    { label: "Invoiced", done: full(invoiced), detail: of(invoiced) },
    { label: "Bill submitted", done: full(invoiced) && toSubmit.length === 0, detail: bills.length > 0 && toSubmit.length > 0 ? `${bills.length - toSubmit.length} of ${bills.length}` : undefined },
    { label: "Paid", done: paid, detail: paid ? undefined : [o.billing.paidPct > 0 && `${o.billing.paidPct}% paid`, o.billing.outstanding > 0 && `${money(o.billing.outstanding)} due`].filter(Boolean).join(" · ") || undefined },
  ];
  return { steps, ordered, ready, delivered, reserved, invoiced, paid, toSubmit, allReady: full(ready), allInvoiced: full(invoiced) };
}

interface Next {
  text: string;
  label: string;
  permission: Permission;
  dialog?: DialogName;
  href?: string;
}

/** The one thing to do now. The other actions stay available at the top of the page. */
function nextStep(o: Order, p: ReturnType<typeof progressOf>): Next {
  if (!o.releasedAt) return { text: "a manager releases the order. Then goods can be bought, delivered and billed.", label: "Release", permission: "gifts:approve", dialog: "release" };
  if (p.reserved > 0) return { text: `${qty(p.reserved)} pieces are in stock for this order and can be delivered.`, label: "Deliver", permission: "inventory:create", dialog: "deliver" };
  if (p.delivered > p.invoiced) return { text: `${qty(p.delivered - p.invoiced)} delivered pieces are not billed yet.`, label: "Create invoice", permission: "finance:create", dialog: "invoice" };
  if (!p.allReady) {
    const po = o.purchaseOrders?.find((x) => ["PENDING_APPROVAL", "ORDERED", "PARTIALLY_RECEIVED"].includes(x.status));
    if (po?.status === "PENDING_APPROVAL") return { text: `purchase order ${po.no} to ${po.supplier.name} waits for approval.`, label: "Open purchase order", permission: "purchase:view", href: `/purchase/orders/${po.id}` };
    if (po) return { text: `goods are on the way from ${po.supplier.name}. Record them when they arrive.`, label: "Receive goods", permission: "purchase:view", href: `/purchase/orders/${po.id}` };
    return { text: `${qty(p.ordered - p.ready)} pieces are still needed. Buy them, or reserve them if they are in stock.`, label: "Buy goods", permission: "purchase:create", dialog: "purchase" };
  }
  if (!p.allInvoiced) return { text: "bill the customer for the rest of the order.", label: "Create invoice", permission: "finance:create", dialog: "invoice" };
  if (p.toSubmit.length) return { text: `submit the bill of ${p.toSubmit[0].no} to the customer.`, label: "Submit bill", permission: "finance:view", href: `/gifts/bills/${p.toSubmit[0].id}` };
  if (!p.paid) return { text: `the customer still has to pay ${money(o.billing.outstanding)}.`, label: "Record payment", permission: "finance:view", href: `/finance/receipts?customerId=${o.customer.id}&invoiceId=${o.invoices.find((i) => i.outstanding > 0)?.id ?? ""}` };
  return { text: "everything is delivered and paid. Close the order.", label: "Close order", permission: "gifts:approve", dialog: "close" };
}

const humanStatus = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

/** Blueprint §05: every quantity of each line, kept apart. */
function LinesTab({ order: o }: { order: Order }) {
  return (
    <Panel flush>
      <LineTable head={["#", "Item", "Price", "Ordered", "Purchased", "Received", "Reserved", "Delivered", "Invoiced", "Returned", "Amount"]}>
        {o.items.map((l) => (
          <tr key={l.id}>
            <Td className="text-ink-faint">{l.lineNo}</Td>
            <Td className="min-w-40">{l.description}</Td>
            <Td num>{money(l.unitPrice)}</Td>
            <Td num className="font-semibold">{qty(l.orderedQty)}</Td>
            <QtyCell v={l.purchasedQty} of={l.orderedQty} />
            <QtyCell v={l.receivedQty} of={l.purchasedQty || l.orderedQty} />
            <Td num>{qty(l.reservedQty)}</Td>
            <QtyCell v={l.deliveredQty} of={l.orderedQty} note={l.freeQty > 0 && `+ ${qty(l.freeQty)} free${l.freeCost ? ` (cost ${money(l.freeCost)})` : ""}`} />
            <QtyCell v={l.invoicedQty} of={l.orderedQty} />
            <Td num className={cn(l.returnedQty > 0 && "text-danger")}>{qty(l.returnedQty)}</Td>
            <Td num>{money(l.unitPrice * l.orderedQty)}</Td>
          </tr>
        ))}
      </LineTable>
    </Panel>
  );
}

function QtyCell({ v, of, note }: { v: number; of: number; note?: string | false }) {
  return <Td num className={cn(v >= of && of > 0 ? "text-success" : v > 0 ? "text-warning" : "text-ink-faint")}>{qty(v)}{note && <span className="block text-xs text-ink-faint">{note}</span>}</Td>;
}

type AddCost = (cost?: { type: string; amount: number }) => void;

/** Freight, duty, tax … the offer was priced with. They are paid to others than the supplier, so each is recorded as an order cost. */
function ImportPlanPanel({ order: o, onExpense }: { order: Order; onExpense?: AddCost }) {
  if (!o.importPlan?.length) return null;
  return (
    <Panel title="Costs of the supplier offers: planned and recorded" flush>
      <LineTable head={["Cost", "Planned in the price", "Recorded", "Difference", ...(onExpense ? [""] : [])]}>
        {o.importPlan.map((c) => (
          <tr key={c.id}>
            <Td>{c.label}</Td>
            <Td num>{money(c.planned)}</Td>
            <Td num className={cn(!c.recorded && "text-warning")}>{money(c.recorded)}</Td>
            <Td num className={cn(c.recorded > c.planned + 0.009 && "font-semibold text-danger")}>{money(c.planned - c.recorded)}</Td>
            {onExpense && (
              <Td>
                <Button size="sm" aria-label={`Record ${c.label}`} onClick={() => onExpense({ type: c.type, amount: Math.max(0, Math.round((c.planned - c.recorded) * 100) / 100) })}>
                  Record
                </Button>
              </Td>
            )}
          </tr>
        ))}
      </LineTable>
      <p className="px-4 py-2.5 text-xs text-ink-faint">The purchase order holds only the supplier&apos;s own price. Record these costs when they are paid, so the profit of the order is right.</p>
    </Panel>
  );
}

function PurchasingTab({ order: o, onExpense, reload }: { order: Order; onExpense?: AddCost; reload: () => void }) {
  return (
    <div className="flex flex-col gap-4">
      <Panel title="Purchase orders" flush>
        {(o.purchaseOrders ?? []).length === 0 ? (
          <p className="p-4 text-[13px] text-ink-faint">No purchase orders yet. Use Purchase to buy what stock cannot cover.</p>
        ) : (
          <LineTable
            head={["PO", "Date", "Supplier", "Value", "Received", "Paid", "Supplier due", "Status"]}
            foot={
              <tr>
                <Td colSpan={3}>Total</Td>
                {(["total", "received", "paid", "due"] as const).map((k) => (
                  <Td key={k} num>{money(o.purchaseOrders!.filter((p) => p.status !== "CANCELLED").reduce((t, p) => t + p[k], 0))}</Td>
                ))}
                <Td />
              </tr>
            }
          >
            {o.purchaseOrders!.map((p) => (
              <tr key={p.id}>
                <Td>
                  <Link href={`/purchase/orders/${p.id}`} className="font-mono text-xs font-semibold text-accent-strong hover:underline">
                    {p.no}
                  </Link>
                </Td>
                <Td>{date(p.date)}</Td>
                <Td>{p.supplier.name}</Td>
                <Td num>{money(p.total)}</Td>
                <Td num>{money(p.received)}</Td>
                <Td num>{money(p.paid)}</Td>
                <Td num className={cn(p.due > 0 && "font-semibold text-warning")}>{money(p.due)}</Td>
                <Td>
                  <Status status={p.status} />
                </Td>
              </tr>
            ))}
          </LineTable>
        )}
      </Panel>
      <ImportPlanPanel order={o} onExpense={onExpense} />
      <ExpensesPanel order={o} onExpense={onExpense} reload={reload} />
    </div>
  );
}

function ExpensesPanel({ order: o, onExpense, reload }: { order: Order; onExpense?: AddCost; reload: () => void }) {
  const { can } = useSession();
  const { act } = useAction();
  const [cancelling, setCancelling] = useState<{ id: string; no: string } | null>(null);
  const mayCancel = can("finance:approve");
  return (
    <Panel
      title="Order costs"
      flush
      actions={
        onExpense && (
          <Button size="sm" onClick={() => onExpense()}>
            <Plus aria-hidden="true" className="size-3.5" />
            Add cost
          </Button>
        )
      }
    >
      {(o.expenses ?? []).length === 0 ? (
        <p className="p-4 text-[13px] text-ink-faint">No printing, transport or other costs recorded.</p>
      ) : (
        <LineTable head={["No.", "Date", "Type", "For", "Supplier / paid from", "Amount", ...(mayCancel ? [""] : [])]}>
          {o.expenses!.map((e) => (
            <tr key={e.id} className={cn(e.cancelledAt && "text-ink-faint line-through")}>
              <Td className="font-mono text-xs">{e.no}</Td>
              <Td>{date(e.date)}</Td>
              <Td>
                {costTypeLabel(e.type)}
                {!e.isDirect && <span className="ml-1 text-xs text-ink-faint">(not in goods cost)</span>}
                {e.product && (
                  <span className="block text-xs text-ink-muted">
                    {e.product.name}: {qty(e.usedQty)} {e.product.unit} used{e.boughtQty > 0 && `, ${qty(e.boughtQty)} bought for ${money(e.boughtAmount)}`} · {e.warehouse?.name}
                  </span>
                )}
                {(e.description || e.cancelReason) && <span className="block text-xs text-ink-faint">{[e.description, e.cancelReason && `Cancelled: ${e.cancelReason}`].filter(Boolean).join(" · ")}</span>}
              </Td>
              <Td className="text-ink-muted">{e.orderItem?.description ?? `Shared by ${e.allocationBasis.toLowerCase()}`}</Td>
              <Td className="text-ink-muted">{e.paidFrom === "STOCK" ? "From stock" : e.paidFrom === "PAYABLE" ? `Owed to ${e.supplier?.name}` : `${e.account?.name ?? humanStatus(e.paidFrom)} (−)`}</Td>
              <Td num>{money(e.amount)}</Td>
              {mayCancel && (
                <Td>
                  {!e.cancelledAt && (
                    <Button size="sm" onClick={() => setCancelling(e)}>
                      Cancel cost
                    </Button>
                  )}
                </Td>
              )}
            </tr>
          ))}
        </LineTable>
      )}
      {cancelling && (
        <ReasonDialog title={`Cancel ${cancelling.no}`} label="Why is it cancelled? The money goes back to the account, or it is no longer owed. Packaging goes back to how the stock was." confirm="Cancel cost" onClose={(reason) => { setCancelling(null); if (reason) void act("cancel", () => post(`/api/finance/order-expenses/${cancelling.id}/cancel`, { reason }), "Cost cancelled").then(reload); }} />
      )}
    </Panel>
  );
}

function DeliveriesTab({ order: o }: { order: Order }) {
  return (
    <Panel flush>
      {o.deliveries.length === 0 ? (
        <p className="p-4 text-[13px] text-ink-faint">Nothing delivered yet.</p>
      ) : (
        <LineTable head={["Challan", "Date", "From", "Quantity", "Received by", "Proof of delivery"]}>
          {o.deliveries.map((d) => (
            <tr key={d.id}>
              <Td>
                <Link href={`/gifts/deliveries/${d.id}`} className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-accent-strong hover:underline">
                  <PackageCheck aria-hidden="true" className="size-3.5" />
                  {d.no}
                </Link>
              </Td>
              <Td>{date(d.date)}</Td>
              <Td>{d.warehouse.name}</Td>
              <Td num>{qty(d.qty)}</Td>
              <Td>{d.receivedBy ?? "—"}</Td>
              <Td><Link href={`/gifts/deliveries/${d.id}`} className={cn("hover:underline", d.proofs ? "text-accent-strong" : "text-warning")}>{d.proofs ? `${d.proofs} file${d.proofs === 1 ? "" : "s"}` : "Attach proof"}</Link></Td>
            </tr>
          ))}
        </LineTable>
      )}
    </Panel>
  );
}

function BillingTab({ order: o }: { order: Order }) {
  return (
    <div className="flex flex-col gap-4">
      <Panel title="Invoices" flush>
        {o.invoices.length === 0 ? (
          <p className="p-4 text-[13px] text-ink-faint">No invoices yet.</p>
        ) : (
          <LineTable head={["Invoice", "Date", "Bill", "Due", "Total", "Received", "Credited", "Open", "Status"]}>
            {o.invoices.map((i) => (
              <tr key={i.id}>
                <Td>
                  <Link href={`/gifts/invoices/${i.id}`} className="font-mono text-xs font-semibold text-accent-strong hover:underline">
                    {i.no}
                  </Link>
                </Td>
                <Td>{date(i.date)}</Td>
                <Td>{i.status === "CANCELLED" ? "—" : <Link href={`/gifts/bills/${i.id}`} className={cn("hover:underline", i.billSubmittedAt ? "text-accent-strong" : "text-warning")}>{i.billSubmittedAt ? `Submitted ${date(i.billSubmittedAt)}` : "Submit bill"}</Link>}</Td>
                <Td>{i.dueDate ? date(i.dueDate) : "—"}</Td>
                <Td num>{money(i.total)}</Td>
                <Td num>{money(i.paid)}</Td>
                <Td num>{money(i.credited)}</Td>
                <Td num className="font-semibold">{money(i.outstanding)}</Td>
                <Td>
                  <Status status={i.status} />
                </Td>
              </tr>
            ))}
          </LineTable>
        )}
      </Panel>
      {o.advances.length > 0 && (
        <Panel title="Advances received" flush>
          <LineTable head={["Receipt", "Date", "Into account", "Received", "Used on invoices", "Left"]}>
            {o.advances.map((a) => (
              <tr key={a.id}>
                <Td><Link href={`/finance/receipts/${a.id}`} className="font-mono text-xs font-semibold text-accent-strong hover:underline">{a.no}</Link></Td>
                <Td>{date(a.date)}</Td>
                <Td>{a.account ? `${a.account.name} (+)` : humanize(a.method)}{a.reference ? ` · ${a.reference}` : ""}</Td>
                <Td num>{money(a.amount)}</Td>
                <Td num>{money(a.applied)}</Td>
                <Td num>{money(a.unapplied)}</Td>
              </tr>
            ))}
          </LineTable>
        </Panel>
      )}
      {o.creditNotes.length > 0 && (
        <Panel title="Credit notes" flush>
          <LineTable head={["Credit note", "Date", "Invoice", "Reason", "Amount"]}>
            {o.creditNotes.map((c) => (
              <tr key={c.id}>
                <Td className="font-mono text-xs font-semibold">{c.no}</Td>
                <Td>{date(c.date)}</Td>
                <Td>{c.invoice.no}</Td>
                <Td className="text-ink-muted">{c.reason}</Td>
                <Td num>{money(c.total)}</Td>
              </tr>
            ))}
          </LineTable>
        </Panel>
      )}
    </div>
  );
}

/** The way from the sales to the net profit, one line per step, so every figure can be checked by hand. */
function CostWalk({ p }: { p: NonNullable<Order["profit"]>["order"] }) {
  const other = p.otherCost - p.sampleCost;
  const rows: [string, string, number, boolean?][] = [
    ["Sales", "Invoiced without VAT, less discount and credit notes", p.revenue],
    ["− Goods cost", "Delivered pieces × average purchase cost in stock", -p.goodsCost],
    ["− Direct costs", "Printing, transport, carton … on this order", -p.directCost],
    ["= Gross profit", "", p.grossProfit, true],
    ["− Samples", "Samples made for the inquiry", -p.sampleCost],
    ["− Other costs", "Costs marked as not part of the goods", -other],
    ["= Order profit", "", p.contribution, true],
    ["− Share of office cost", "Rent, salary and bills of the month, shared by sales", -p.overhead],
    ["= Net profit", "", p.netProfit, true],
  ];
  return (
    <Panel title="How the profit is made up" flush>
      <LineTable head={["Step", "Where it comes from", "BDT"]}>
        {rows.map(([label, from, value, strong]) => (
          <tr key={label} className={cn(strong && "bg-control/60 font-semibold")}>
            <Td className="whitespace-nowrap">{label}</Td>
            <Td className="text-ink-muted">{from}</Td>
            <Td num><Profit value={value || 0} /></Td>
          </tr>
        ))}
      </LineTable>
    </Panel>
  );
}

/** Blueprint §06: estimated vs actual gross profit, contribution and net profit. */
function ProfitTab({ order: o, onExpense, reload }: { order: Order; onExpense?: AddCost; reload: () => void }) {
  const p = o.profit!;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Estimated gross profit" value={money(p.order.estProfit)} hint={`Quoted margin ${pct(p.order.estMarginPct)}`} />
        <Stat label="Actual gross profit" value={money(p.order.grossProfit)} tone={p.order.grossProfit < 0 ? "bad" : "good"} hint={`Margin ${pct(p.order.grossMarginPct)} on recognised revenue`} />
        <Stat label="Net profit" value={money(p.order.netProfit)} tone={p.order.netProfit < 0 ? "bad" : "good"} hint={`After samples, other costs and ${money(p.order.overhead)} office cost`} />
        <Stat label="Variance vs estimate" value={money(p.order.variance)} tone={p.order.variance < 0 ? "bad" : "good"} hint="Actual GP − estimated GP" />
      </div>
      <CostWalk p={p.order} />
      <Panel title="By item" flush>
        <LineTable
          head={["Item", "Est. revenue", "Est. cost", "Est. GP", "Revenue", "Goods cost", "Direct costs", "Gross profit", "Margin", "Other costs", "Office share", "Net profit", "Pieces", "Full cost / piece"]}
          foot={
            <tr>
              <Td>Total</Td>
              <Td num>{money(p.order.estRevenue)}</Td>
              <Td num>{money(p.order.estCost)}</Td>
              <Td num>{money(p.order.estProfit)}</Td>
              <Td num>{money(p.order.revenue)}</Td>
              <Td num>{money(p.order.goodsCost)}</Td>
              <Td num>{money(p.order.directCost)}</Td>
              <Td num><Profit value={p.order.grossProfit} /></Td>
              <Td num>{pct(p.order.grossMarginPct)}</Td>
              <Td num>{money(p.order.otherCost)}</Td>
              <Td num>{money(p.order.overhead)}</Td>
              <Td num><Profit value={p.order.netProfit} /></Td>
              <Td />
              <Td />
            </tr>
          }
        >
          {p.items.map((i) => (
            <tr key={i.orderItemId}>
              <Td className="min-w-40">{i.description}</Td>
              <Td num>{money(i.estRevenue)}</Td>
              <Td num>{money(i.estCost)}</Td>
              <Td num>{money(i.estProfit)}</Td>
              <Td num>{money(i.revenue)}</Td>
              <Td num>{money(i.goodsCost)}</Td>
              <Td num>{money(i.directCost)}</Td>
              <Td num><Profit value={i.grossProfit} /></Td>
              <Td num>{pct(i.grossMarginPct)}</Td>
              <Td num>{money(i.otherCost)}</Td>
              <Td num>{money(i.overhead)}</Td>
              <Td num><Profit value={i.netProfit} /></Td>
              <Td num>{qty(i.soldQty)}</Td>
              <Td num className="font-semibold">{i.fullUnitCost === null ? "—" : money(i.fullUnitCost)}</Td>
            </tr>
          ))}
        </LineTable>
      </Panel>
      <p className="text-xs text-ink-faint">Revenue is what has been invoiced, less discounts and credit notes. Goods cost is what was delivered, at the average cost in stock. The office cost of a month (Finance › Office Costs) is shared over the orders invoiced in that month, by their sales. Full cost per piece is every cost together, divided by the pieces delivered and kept.</p>
      <ExpensesPanel order={o} onExpense={onExpense} reload={reload} />
    </div>
  );
}
