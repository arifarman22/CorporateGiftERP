"use client";

import { useEffect, useState } from "react";
import { apiRequest } from "@/lib/api/client";
import { CompanyField, type CompanyName } from "@/components/erp/company-field";
import { LineTable, money, post, put, qty, Td, useAction, useApi } from "@/components/erp/kit";
import { options, useLookups, usualAccount } from "@/components/erp/lookups";
import { MoneyFields, PaidFromField } from "@/components/erp/money-fields";
import { ProofFiles, uploadFiles } from "@/components/erp/proof-files";
import { WithCreate } from "@/components/erp/quick-create";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { CheckboxField, SearchSelectField, SelectField, TextAreaField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { COST_TYPES, costType, costTypeLabel, isStocked, PACKAGING_CATEGORY } from "@/lib/cost-types";
import { NO_TERMS, PoAmountFields, PoTermFields, termsBody } from "@/components/purchase/po-terms";
import { discountLeft, invoiceDiscount, round2 } from "@/lib/money";
import { poTotals } from "@/lib/po-total";
import { useSession } from "@/lib/auth/session";
import { toDateInput, todayIso } from "@/lib/validation";
import { NUMBER, plainNumber, POSITIVE } from "@/lib/form-check";

export interface OrderLine {
  id: string;
  lineNo: number;
  description: string;
  qty: number;
  unitPrice: number;
  estUnitCost?: number;
  orderedQty: number;
  purchasedQty: number;
  receivedQty: number;
  reservedQty: number;
  deliveredQty: number;
  /** Extra pieces given free, on top. */
  freeQty: number;
  freeCost?: number;
  invoicedQty: number;
  returnedQty: number;
  sourcing?: { supplierId: string; supplierName: string; unitCost: number; qty: number }[];
  reservations: { qty: number; warehouseId: string; warehouse: { name: string } }[];
}

interface PlanRow {
  orderItemId: string;
  freeStock: number;
  toBuy: number;
  toReserve: number;
}

type Close = (saved: boolean) => void;

const qtyInput = "h-9 w-24 rounded border border-line-strong bg-surface px-2 text-right text-[13px] tabular-nums";

function Footer({ onClose, busy, label, disabled }: { onClose: Close; busy: boolean; label: string; disabled?: boolean }) {
  return (
    <>
      <Button onClick={() => onClose(false)}>Cancel</Button>
      <Button type="submit" variant="primary" loading={busy} disabled={disabled}>
        {label}
      </Button>
    </>
  );
}

function useWarehouse() {
  const lookups = useLookups();
  const [warehouseId, setWarehouseId] = useState("");
  const chosen = warehouseId || lookups?.warehouses[0]?.id || "";
  return { lookups, warehouseId: chosen, setWarehouseId };
}

function usePlan(orderId: string, warehouseId: string) {
  const [plan, setPlan] = useState<Record<string, PlanRow>>({});
  useEffect(() => {
    if (!warehouseId) return;
    let cancelled = false;
    apiRequest<PlanRow[]>(`/api/gifts/orders/${orderId}/plan?warehouseId=${warehouseId}`).then(
      (rows) => !cancelled && setPlan(Object.fromEntries(rows.map((r) => [r.orderItemId, r]))),
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [orderId, warehouseId]);
  return plan;
}

/** Purchase planning: demand less free stock, then one PO per supplier (blueprint §05). */
export function PurchaseDialog({ orderId, lines, onClose }: { orderId: string; lines: OrderLine[]; onClose: Close }) {
  const { lookups, warehouseId, setWarehouseId } = useWarehouse();
  const plan = usePlan(orderId, warehouseId);
  const { pending, act } = useAction();
  const suggested = lines.flatMap((l) => l.sourcing ?? []).map((s) => s.supplierId);
  const [supplierId, setSupplierId] = useState(suggested[0] ?? "");
  const [date, setDate] = useState(todayIso());
  const [expectedDate, setExpected] = useState("");
  const [rows, setRows] = useState<Record<string, { qty: string; unitCost: string }>>({});

  // Default each line from the plan and the sourcing decision for this supplier.
  const row = (l: OrderLine) => {
    if (rows[l.id]) return rows[l.id];
    const source = l.sourcing?.find((s) => s.supplierId === supplierId);
    const toBuy = plan[l.id]?.toBuy ?? 0;
    return { qty: String(source ? Math.min(source.qty, toBuy) : l.sourcing?.length ? 0 : toBuy), unitCost: String(source?.unitCost ?? l.estUnitCost ?? 0) };
  };
  const setRow = (id: string, p: Partial<{ qty: string; unitCost: string }>, l: OrderLine) => setRows((r) => ({ ...r, [id]: { ...row(l), ...p } }));
  const [terms, setTerms] = useState(NO_TERMS);
  const total = poTotals({ ...terms, items: lines.map(row) }).grand;

  return (
    <Dialog
      open
      size="2xl"
      title="Purchase for this order"
      description="Quantities to buy are the order demand less what is bought, reserved or free in stock. Make one purchase order per supplier."
      onClose={() => onClose(false)}
      onSubmit={async (e) => {
        e.preventDefault();
        const items = lines.map((l) => ({ orderItemId: l.id, qty: Number(row(l).qty) || 0, unitCost: Number(row(l).unitCost) || 0 })).filter((i) => i.qty > 0);
        if (await act("save", () => post(`/api/gifts/orders/${orderId}/purchase-orders`, { supplierId, date, expectedDate: expectedDate || null, items, terms: termsBody(terms) }), "Purchase order created")) onClose(true);
      }}
      footer={<Footer onClose={onClose} busy={pending === "save"} label={`Create PO · ${money(total)}`} disabled={!!supplierId && total <= 0} />}
    >
      <div className="flex flex-col gap-4">
        <FieldGrid className="lg:grid-cols-4">
          <WithCreate kind="supplier" onCreated={(id) => { setSupplierId(id); setRows({}); }}>
            <SearchSelectField label="Supplier" required value={supplierId} options={[{ value: "", label: "Choose a supplier" }, ...options(lookups?.suppliers)]} onChange={(e) => { setSupplierId(e.target.value); setRows({}); }} />
          </WithCreate>
          <WithCreate kind="warehouse" onCreated={setWarehouseId}>
            <SelectField label="Check stock in" value={warehouseId} options={options(lookups?.warehouses)} onChange={(e) => setWarehouseId(e.target.value)} />
          </WithCreate>
          <TextField label="PO date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          <TextField label="Expected" type="date" value={expectedDate} onChange={(e) => setExpected(e.target.value)} />
        </FieldGrid>
        <LineTable head={["Item", "Ordered", "Bought", "Free stock", "To buy", "Sourced from", "Qty", "Unit cost"]}>
          {lines.map((l) => (
            <tr key={l.id}>
              <Td>{l.description}</Td>
              <Td num>{qty(l.orderedQty)}</Td>
              <Td num>{qty(l.purchasedQty)}</Td>
              <Td num>{qty(plan[l.id]?.freeStock ?? 0)}</Td>
              <Td num className="font-semibold">{qty(plan[l.id]?.toBuy ?? 0)}</Td>
              <Td className="text-xs text-ink-muted">{(l.sourcing ?? []).map((s) => `${s.supplierName} ${qty(s.qty)} @ ${money(s.unitCost)}`).join("; ") || "—"}</Td>
              <Td>
                <input aria-label={`Quantity of ${l.description}`} inputMode="decimal" className={qtyInput} value={row(l).qty} onChange={(e) => setRow(l.id, { qty: e.target.value }, l)} />
              </Td>
              <Td>
                <input aria-label={`Unit cost of ${l.description}`} required={Number(row(l).qty) > 0} {...NUMBER} inputMode="decimal" className={qtyInput} value={row(l).unitCost} onChange={(e) => setRow(l.id, { unitCost: e.target.value }, l)} />
              </Td>
            </tr>
          ))}
        </LineTable>
        <PoAmountFields value={terms} onChange={setTerms} />
        <details>
          <summary className="cursor-pointer text-[13px] font-medium">Conditions on the purchase order</summary>
          <div className="mt-3">
            <PoTermFields value={terms} onChange={setTerms} />
          </div>
        </details>
      </div>
    </Dialog>
  );
}

/** Reserve free stock for order lines (or release with a negative quantity). */
export function ReserveDialog({ orderId, lines, onClose }: { orderId: string; lines: OrderLine[]; onClose: Close }) {
  const { lookups, warehouseId, setWarehouseId } = useWarehouse();
  const plan = usePlan(orderId, warehouseId);
  const { pending, act } = useAction();
  const [rows, setRows] = useState<Record<string, string>>({});
  const value = (l: OrderLine) => rows[l.id] ?? String(plan[l.id]?.toReserve ?? 0);
  return (
    <Dialog
      open
      size="xl"
      title="Reserve stock"
      description="Reserved stock is held for this order and cannot be used by others. Enter a negative quantity to release."
      onClose={() => onClose(false)}
      onSubmit={async (e) => {
        e.preventDefault();
        const items = lines.map((l) => ({ orderItemId: l.id, qty: Number(value(l)) || 0 })).filter((i) => i.qty !== 0);
        if (await act("save", () => post(`/api/gifts/orders/${orderId}/reserve`, { warehouseId, items }), "Reservation saved")) onClose(true);
      }}
      footer={<Footer onClose={onClose} busy={pending === "save"} label="Save reservation" />}
    >
      <div className="flex flex-col gap-4">
        <SelectField label="Warehouse" required value={warehouseId} options={options(lookups?.warehouses)} onChange={(e) => { setWarehouseId(e.target.value); setRows({}); }} className="max-w-xs" />
        <LineTable head={["Item", "Ordered", "Delivered", "Reserved", "Free stock", "Reserve"]}>
          {lines.map((l) => (
            <tr key={l.id}>
              <Td>{l.description}</Td>
              <Td num>{qty(l.orderedQty)}</Td>
              <Td num>{qty(l.deliveredQty)}</Td>
              <Td num>{qty(l.reservedQty)}</Td>
              <Td num>{qty(plan[l.id]?.freeStock ?? 0)}</Td>
              <Td>
                <input aria-label={`Reserve ${l.description}`} inputMode="decimal" className={qtyInput} value={value(l)} onChange={(e) => setRows((r) => ({ ...r, [l.id]: e.target.value }))} />
              </Td>
            </tr>
          ))}
        </LineTable>
      </div>
    </Dialog>
  );
}

/** Delivery challan: partial deliveries allowed; stock cannot go negative. */
export function DeliveryDialog({ orderId, lines, address, onClose }: { orderId: string; lines: OrderLine[]; address: string | null; onClose: (id?: string) => void }) {
  const { lookups, warehouseId, setWarehouseId } = useWarehouse();
  const { pending, act } = useAction();
  const [f, setF] = useState({ date: todayIso(), receivedBy: "", vehicleNo: "", podRef: "", notes: "" });
  const [files, setFiles] = useState<File[]>([]);
  const [rows, setRows] = useState<Record<string, string>>({});
  const [free, setFree] = useState<Record<string, string>>({});
  const value = (l: OrderLine) => rows[l.id] ?? String(Math.max(0, Math.min(l.orderedQty - l.deliveredQty, l.reservations.filter((r) => r.warehouseId === warehouseId).reduce((t, r) => t + r.qty, 0))));
  return (
    <Dialog
      open
      size="xl"
      title="New delivery challan"
      description={address ? `Deliver to: ${address}` : undefined}
      onClose={() => onClose()}
      onSubmit={async (e) => {
        e.preventDefault();
        const items = lines.map((l) => ({ orderItemId: l.id, qty: Number(value(l)) || 0, freeQty: Number(free[l.id]) || 0 })).filter((i) => i.qty + i.freeQty > 0);
        const d = await act("save", () => post<{ id: string; invoice: { no: string } | null }>(`/api/gifts/orders/${orderId}/deliveries`, { ...f, warehouseId, items }));
        if (!d) return;
        await act("save", () => uploadFiles("GIFT_DELIVERY", d.id, files), d.invoice ? `Delivery recorded. Invoice ${d.invoice.no} was made for it` : "Delivery recorded");
        onClose(d.id);
      }}
      footer={
        <>
          <Button onClick={() => onClose()}>Cancel</Button>
          <Button type="submit" variant="primary" loading={pending === "save"}>
            Deliver
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <FieldGrid className="lg:grid-cols-3">
          <WithCreate kind="warehouse" onCreated={(id) => { setWarehouseId(id); setRows({}); }}>
            <SelectField label="From warehouse" required value={warehouseId} options={options(lookups?.warehouses)} onChange={(e) => { setWarehouseId(e.target.value); setRows({}); }} />
          </WithCreate>
          <TextField label="Date" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          <TextField label="Vehicle no." value={f.vehicleNo} onChange={(e) => setF({ ...f, vehicleNo: e.target.value })} />
          <TextField label="Received by" value={f.receivedBy} onChange={(e) => setF({ ...f, receivedBy: e.target.value })} />
          <TextField label="Proof of delivery ref." value={f.podRef} onChange={(e) => setF({ ...f, podRef: e.target.value })} hint="Signed challan no., photo ref." />
          <TextAreaField label="Notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={1} />
        </FieldGrid>
        <ProofFiles label="Proof of delivery files" hint="Signed challan or photo." onChange={setFiles} />
        <LineTable head={["Item", "Ordered", "Delivered", "Reserved here", "Deliver now", "Free extra"]}>
          {lines.map((l) => (
            <tr key={l.id}>
              <Td>{l.description}</Td>
              <Td num>{qty(l.orderedQty)}</Td>
              <Td num>{qty(l.deliveredQty)}</Td>
              <Td num>{qty(l.reservations.filter((r) => r.warehouseId === warehouseId).reduce((t, r) => t + r.qty, 0))}</Td>
              <Td>
                <input aria-label={`Deliver ${l.description}`} inputMode="decimal" className={qtyInput} value={value(l)} onChange={(e) => setRows((r) => ({ ...r, [l.id]: e.target.value }))} />
              </Td>
              <Td>
                <input aria-label={`Free extra ${l.description}`} {...NUMBER} inputMode="decimal" placeholder="0" className={qtyInput} value={free[l.id] ?? ""} onChange={(e) => setFree((r) => ({ ...r, [l.id]: e.target.value }))} />
              </Td>
            </tr>
          ))}
        </LineTable>
        <p className="text-xs text-ink-faint">Free extra: pieces you give the customer on top of the order, for example 1,000 and 20 free. They leave the stock and their cost lowers the profit of the order, but they are not billed.</p>
      </div>
    </Dialog>
  );
}

/** Invoice delivered quantities; never more than ordered (no duplicate billing). */
export function InvoiceDialog({ orderId, lines, creditDays, vatPct, orderDiscount, discountGiven, advance, onClose }: { orderId: string; lines: OrderLine[]; creditDays: number; vatPct: number; orderDiscount: number; discountGiven: number; advance: number; onClose: (id?: string) => void }) {
  const { pending, act } = useAction();
  const due = (d: string) => new Date(new Date(`${d}T00:00:00Z`).getTime() + creditDays * 86_400_000).toISOString().slice(0, 10);
  const [f, setF] = useState(() => ({ date: todayIso(), dueDate: due(todayIso()), discount: null as string | null, discountReason: "", notes: "" }));
  const { can } = useSession();
  const [rows, setRows] = useState<Record<string, string>>({});
  const value = (l: OrderLine) => rows[l.id] ?? String(Math.max(0, l.deliveredQty - l.invoicedQty));
  const subtotal = lines.reduce((t, l) => t + (Number(value(l)) || 0) * l.unitPrice, 0);
  // The agreed discount follows the billed amount until someone types another one.
  const agreed = invoiceDiscount({
    orderDiscount,
    orderSubtotal: lines.reduce((t, l) => t + l.orderedQty * l.unitPrice, 0),
    alreadyGiven: discountGiven,
    amount: subtotal,
    completes: lines.every((l) => l.invoicedQty + (Number(value(l)) || 0) + 1e-9 >= l.orderedQty),
  });
  const discount = f.discount ?? String(agreed);
  const net = subtotal - (Number(discount) || 0);
  const left = discountLeft(orderDiscount, discountGiven);
  const extra = (Number(discount) || 0) > left + 0.009;
  const blocked = extra && !can("finance:approve");
  return (
    <Dialog
      open
      size="xl"
      title="New invoice"
      description="Defaults to what is delivered but not yet billed."
      onClose={() => onClose()}
      onSubmit={async (e) => {
        e.preventDefault();
        const items = lines.map((l) => ({ orderItemId: l.id, qty: Number(value(l)) || 0 })).filter((i) => i.qty > 0);
        const inv = await act("save", () => post<{ id: string }>(`/api/gifts/orders/${orderId}/invoices`, { ...f, discount: f.discount ?? undefined, dueDate: f.dueDate || null, items }), "Invoice created");
        if (inv) onClose(inv.id);
      }}
      footer={
        <>
          <Button onClick={() => onClose()}>Cancel</Button>
          <Button type="submit" variant="primary" loading={pending === "save"} disabled={subtotal <= 0 || blocked}>
            Create invoice · {money(net + (net * vatPct) / 100)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <FieldGrid className="lg:grid-cols-4">
          <TextField label="Invoice date" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value, dueDate: due(e.target.value) })} />
          <TextField label="Due date" type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} hint={`${creditDays} days credit`} />
          <TextField label="Discount (BDT)" inputMode="decimal" value={discount} hint={orderDiscount > 0 ? `${money(orderDiscount)} agreed on the order` : undefined} onChange={(e) => setF({ ...f, discount: e.target.value })} />
          <TextField label="Notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </FieldGrid>
        {extra && can("finance:approve") && (
          <TextField label="Reason for the extra discount" required value={f.discountReason} onChange={(e) => setF({ ...f, discountReason: e.target.value })} hint={`${money(left)} of the agreed discount is left; the rest is recorded as your approval.`} />
        )}
        {extra && !can("finance:approve") && (
          <p role="alert" className="rounded border border-warning/30 bg-warning/10 px-3 py-2 text-[13px] text-warning">
            Only {money(left)} of the agreed discount is left. The owner or general manager must issue an invoice with a larger one.
          </p>
        )}
        <LineTable head={["Item", "Ordered", "Delivered", "Invoiced", "Price", "Bill now"]}>
          {lines.map((l) => (
            <tr key={l.id}>
              <Td>{l.description}</Td>
              <Td num>{qty(l.orderedQty)}</Td>
              <Td num>{qty(l.deliveredQty)}</Td>
              <Td num>{qty(l.invoicedQty)}</Td>
              <Td num>{money(l.unitPrice)}</Td>
              <Td>
                <input aria-label={`Bill ${l.description}`} inputMode="decimal" className={qtyInput} value={value(l)} onChange={(e) => setRows((r) => ({ ...r, [l.id]: e.target.value }))} />
              </Td>
            </tr>
          ))}
        </LineTable>
        <p className="text-right text-[13px] text-ink-muted">
          Subtotal {money(subtotal)} · VAT {vatPct}% · Total <span className="font-semibold text-ink">{money(net + (net * vatPct) / 100)}</span>
          {advance > 0 && <span className="block">The advance of {money(advance)} is used on this invoice; {money(Math.max(0, net + (net * vatPct) / 100 - advance))} stays open.</span>}
        </p>
      </div>
    </Dialog>
  );
}

export interface OrderDetails {
  id: string;
  customerPoNo: string | null;
  customerPoDate: string | null;
  deliveryDate: string | null;
  billSubmissionDate: string | null;
  creditDays: number;
  deliveryAddress: string | null;
  paymentTerms: string | null;
  notes: string | null;
  ownerId: string | null;
  vatPct: number;
  expected: { aitPct: number };
  invoices: { status: string }[];
  company: CompanyName;
  deliveries: unknown[];
  advances: unknown[];
  /** Left out for those who may not see the costs. */
  purchaseOrders?: { status: string }[];
}

/** Money paid ahead for the order; it pays the order's invoices by itself. */
export function AdvanceDialog({ orderId, toPay, onClose }: { orderId: string; toPay: number; onClose: Close }) {
  const { pending, act } = useAction();
  const lookups = useLookups();
  const [f, setF] = useState({ date: todayIso(), amount: "", method: "BANK", accountId: "", reference: "", notes: "" });
  const [files, setFiles] = useState<File[]>([]);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  return (
    <Dialog
      open
      size="lg"
      title="Receive advance"
      description={`${money(toPay)} of this order is still to be paid. The advance is used on the order's invoices automatically.`}
      onClose={() => onClose(false)}
      onSubmit={async (e) => {
        e.preventDefault();
        const saved = await act("save", () => post<{ id: string; no: string }>(`/api/gifts/orders/${orderId}/advances`, { ...f, accountId: f.accountId || usualAccount(lookups, f.method) }));
        if (!saved) return;
        await act("save", () => uploadFiles("CUSTOMER_RECEIPT", saved.id, files), `Advance ${saved.no} received`);
        onClose(true);
      }}
      footer={<Footer onClose={onClose} busy={pending === "save"} label="Save advance" />}
    >
      <FieldGrid>
        <TextField label="Amount (BDT)" required {...POSITIVE} inputMode="decimal" value={f.amount} onChange={(e) => set({ amount: e.target.value })} />
        <div className="flex items-end gap-2">
          {[30, 50, 100].map((p) => (
            <Button key={p} onClick={() => set({ amount: String(round2((toPay * p) / 100)) })}>
              {p}%
            </Button>
          ))}
        </div>
        <TextField label="Date" type="date" required value={f.date} onChange={(e) => set({ date: e.target.value })} />
        <TextField label="Reference" value={f.reference} onChange={(e) => set({ reference: e.target.value })} hint="Cheque, transfer or transaction no." />
        <MoneyFields direction="in" lookups={lookups} value={f} amount={f.amount} onChange={set} />
        <TextField label="Notes" value={f.notes} onChange={(e) => set({ notes: e.target.value })} />
        <ProofFiles hint="Signed receipt, cheque or deposit slip." onChange={setFiles} />
      </FieldGrid>
    </Dialog>
  );
}

/** Customer PO, dates, tax, credit, employee and address of an open order. */
export function OrderDetailsDialog({ order: o, onClose }: { order: OrderDetails; onClose: Close }) {
  const { pending, act } = useAction();
  const lookups = useLookups();
  const billed = o.invoices.some((i) => i.status !== "CANCELLED");
  const inUse = billed || o.deliveries.length > 0 || o.advances.length > 0 || !!o.purchaseOrders?.some((p) => p.status !== "CANCELLED");
  const [f, setF] = useState({
    companyId: o.company.id,
    ownerId: o.ownerId ?? "",
    vatPct: String(o.vatPct),
    aitPct: String(o.expected.aitPct),
    customerPoNo: o.customerPoNo ?? "",
    customerPoDate: toDateInput(o.customerPoDate),
    deliveryDate: toDateInput(o.deliveryDate),
    billSubmissionDate: toDateInput(o.billSubmissionDate),
    creditDays: String(o.creditDays),
    deliveryAddress: o.deliveryAddress ?? "",
    paymentTerms: o.paymentTerms ?? "",
    notes: o.notes ?? "",
  });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  return (
    <Dialog
      open
      size="lg"
      title="Order details"
      description="These dates drive the reminders for delivery, bill submission and payment."
      onClose={() => onClose(false)}
      onSubmit={async (e) => {
        e.preventDefault();
        if (await act("save", () => put(`/api/gifts/orders/${o.id}`, { ...f, ownerId: f.ownerId || undefined, vatPct: f.vatPct || 0, aitPct: f.aitPct || 0, creditDays: f.creditDays === "" ? null : f.creditDays }), "Order saved")) onClose(true);
      }}
      footer={<Footer onClose={onClose} busy={pending === "save"} label="Save" />}
    >
      <FieldGrid>
        <CompanyField lookups={lookups} value={f.companyId} current={o.company} disabled={inUse} hint={inUse ? "Locked: documents or advances are already in its name" : undefined} onChange={(companyId) => set({ companyId })} />
        <TextField label="Customer PO / work order no." value={f.customerPoNo} onChange={(e) => set({ customerPoNo: e.target.value })} />
        <TextField label="Customer PO date" type="date" value={f.customerPoDate} onChange={(e) => set({ customerPoDate: e.target.value })} />
        <TextField label="Delivery date" type="date" value={f.deliveryDate} onChange={(e) => set({ deliveryDate: e.target.value })} />
        <TextField label="Bill submission date" type="date" value={f.billSubmissionDate} onChange={(e) => set({ billSubmissionDate: e.target.value })} />
        <TextField label="VAT %" {...NUMBER} inputMode="decimal" value={f.vatPct} disabled={billed} onChange={(e) => set({ vatPct: e.target.value })} hint={billed ? "Locked: the order is already invoiced" : "Used on the invoices of this order"} />
        <TextField label="AIT %" {...NUMBER} inputMode="decimal" value={f.aitPct} onChange={(e) => set({ aitPct: e.target.value })} hint="Income tax the customer keeps back" />
        <WithCreate kind="employee" onCreated={(ownerId) => set({ ownerId })}>
          <SearchSelectField label="Assign employee" value={f.ownerId} options={[{ value: "", label: "Not assigned" }, ...options(lookups?.users)]} onChange={(e) => set({ ownerId: e.target.value })} />
        </WithCreate>
        <TextField label="Credit days" inputMode="numeric" value={f.creditDays} onChange={(e) => set({ creditDays: e.target.value })} hint="Empty = the customer's. Used for new invoices." />
        <TextField label="Payment terms" value={f.paymentTerms} onChange={(e) => set({ paymentTerms: e.target.value })} />
        <TextAreaField label="Delivery address" value={f.deliveryAddress} onChange={(e) => set({ deliveryAddress: e.target.value })} rows={2} />
        <TextAreaField label="Notes" value={f.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} />
      </FieldGrid>
    </Dialog>
  );
}

const OWN_TYPE = "own";

/** Actual cost on the order (printing, transport, …), posted to the ledger. `used`: types typed on this order before. */
export function ExpenseDialog({ orderId, lines, used, preset, onClose }: { orderId: string; lines: OrderLine[]; used: { type: string; isDirect: boolean }[]; preset?: { type: string; amount: number }; onClose: Close }) {
  const lookups = useLookups();
  const { pending, act } = useAction();
  const [f, setF] = useState({ date: todayIso(), type: !preset ? "PRINTING" : COST_TYPES.some((t) => t.id === preset.type) ? preset.type : OWN_TYPE, ownType: preset?.type ?? "", isDirect: true, description: "", orderItemId: "", allocationBasis: "VALUE", supplierId: "", amount: preset?.amount ? String(preset.amount) : "", paidFrom: "PAYABLE", accountId: "", productId: "", warehouseId: "", boughtQty: "", usedQty: "" });
  const [fromStock, setFromStock] = useState(false);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const own = f.type === OWN_TYPE;
  const earlier = [...new Map(used.filter((u) => !COST_TYPES.some((t) => t.id === u.type)).map((u) => [u.type, u.isDirect]))];
  const direct = own ? f.isDirect : (earlier.find(([type]) => type === f.type)?.[1] ?? costType(f.type, undefined).isDirect);
  // Cartons and packaging are things in stock; every other cost is only money.
  const stocked = isStocked(own ? f.ownType : f.type);
  const using = stocked && fromStock;
  const warehouseId = f.warehouseId || lookups?.warehouses[0]?.id || "";
  const isPackaging = (p: { category: string | null }) => p.category?.trim().toLowerCase() === PACKAGING_CATEGORY.toLowerCase();
  const items = [...(lookups?.products ?? [])].sort((a, b) => Number(isPackaging(b)) - Number(isPackaging(a)));
  const unit = items.find((p) => p.id === f.productId)?.unit ?? "";
  const { data: stock } = useApi<{ available: number; avgCost: number }>(stocked && f.productId && warehouseId ? `/api/inventory/availability?productId=${f.productId}&warehouseId=${warehouseId}` : null);
  const number = (text: string) => Number(plainNumber(text)) || 0;
  const free = stock?.available ?? 0;
  const left = round2(free + (using ? 0 : number(f.boughtQty)) - number(f.usedQty));
  return (
    <Dialog
      open
      size="lg"
      title="Add order cost"
      description={direct ? "This cost becomes part of the cost of the goods (gross profit)." : "This cost does not change the cost of the goods; it lowers the profit of the order."}
      onClose={() => onClose(false)}
      onSubmit={async (e) => {
        e.preventDefault();
        if (await act("save", () => post(`/api/gifts/orders/${orderId}/expenses`, {
          ...f,
          type: own ? f.ownType : f.type,
          isDirect: direct,
          ...(stocked ? { warehouseId } : { productId: "", warehouseId: "", boughtQty: 0, usedQty: 0 }),
          ...(using ? { paidFrom: "STOCK", accountId: "", supplierId: "", amount: 0, boughtQty: 0 } : {}),
        }), "Cost added")) onClose(true);
      }}
      footer={<Footer onClose={onClose} busy={pending === "save"} label="Add cost" />}
    >
      <FieldGrid>
        <SelectField label="Type" required value={f.type} options={[...COST_TYPES.map((t) => ({ value: t.id, label: t.label })), ...earlier.map(([type]) => ({ value: type, label: costTypeLabel(type) })), { value: OWN_TYPE, label: "+ Write my own…" }]} onChange={(e) => set({ type: e.target.value })} />
        <TextField label="Date" type="date" required value={f.date} onChange={(e) => set({ date: e.target.value })} />
        {own && (
          <>
            <TextField label="Name of the cost" required maxLength={60} value={f.ownType} onChange={(e) => set({ ownType: e.target.value })} placeholder="e.g. Ribbon, Courier, Tips" />
            <CheckboxField label="Part of the cost of the goods" hint="Off: it only lowers the profit of the order" checked={f.isDirect} onChange={(e) => set({ isDirect: e.target.checked })} />
          </>
        )}
        {stocked && (
          <>
            <SelectField
              label="Where it comes from"
              required
              value={fromStock ? "STOCK" : "BUY"}
              options={[
                { value: "BUY", label: "Bought now" },
                { value: "STOCK", label: "Used from stock" },
              ]}
              onChange={(e) => setFromStock(e.target.value === "STOCK")}
            />
            <WithCreate kind="packaging" onCreated={(productId) => set({ productId })}>
              <SearchSelectField label="Carton / packaging item" required value={f.productId} options={[{ value: "", label: "Choose an item" }, ...options(items)]} onChange={(e) => set({ productId: e.target.value })} />
            </WithCreate>
            <WithCreate kind="warehouse" onCreated={(id) => set({ warehouseId: id })}>
              <SelectField label="Warehouse" required value={warehouseId} options={options(lookups?.warehouses)} onChange={(e) => set({ warehouseId: e.target.value })} hint={stock ? `In stock and free: ${qty(free)} ${unit}${free > 0 ? `, average ${money(stock.avgCost)}` : ""}` : undefined} />
            </WithCreate>
            {!using && <TextField label="Quantity bought" required {...POSITIVE} inputMode="decimal" value={f.boughtQty} onChange={(e) => set({ boughtQty: e.target.value })} hint="All of it goes into stock" />}
            <TextField
              label="Used on this order"
              required
              {...POSITIVE}
              inputMode="decimal"
              value={f.usedQty}
              onChange={(e) => set({ usedQty: e.target.value })}
              hint={stock && left >= 0 ? `Left in stock after this: ${qty(left)} ${unit}` : "Only this part is a cost of the order"}
              error={stock && number(f.usedQty) > 0 && left < 0 ? `${qty(-left)} ${unit} more than there is in stock` : undefined}
            />
          </>
        )}
        <SelectField label="For item" value={f.orderItemId} options={[{ value: "", label: "Whole order (shared)" }, ...lines.map((l) => ({ value: l.id, label: l.description }))]} onChange={(e) => set({ orderItemId: e.target.value })} />
        {!f.orderItemId && (
          <SelectField
            label="Share between items by"
            value={f.allocationBasis}
            options={[
              { value: "VALUE", label: "Value" },
              { value: "QUANTITY", label: "Quantity" },
            ]}
            onChange={(e) => set({ allocationBasis: e.target.value })}
          />
        )}
        {!using && (
          <>
            <TextField label={stocked ? "Total bill (BDT)" : "Amount (BDT)"} required {...POSITIVE} inputMode="decimal" value={f.amount} onChange={(e) => set({ amount: e.target.value })} hint={stocked ? "For everything that was bought" : undefined} />
            <PaidFromField value={f} amount={f.amount} lookups={lookups} onChange={set} />
            <WithCreate kind="supplier" onCreated={(supplierId) => set({ supplierId })}>
              <SearchSelectField label="Supplier" required={f.paidFrom === "PAYABLE"} value={f.supplierId} options={[{ value: "", label: "None" }, ...options(lookups?.suppliers)]} onChange={(e) => set({ supplierId: e.target.value })} />
            </WithCreate>
          </>
        )}
        <TextField label="Description" value={f.description} onChange={(e) => set({ description: e.target.value })} />
      </FieldGrid>
    </Dialog>
  );
}
