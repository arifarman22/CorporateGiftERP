"use client";

import { Ban, Check, PackageOpen, Pencil, Printer, Wallet, X } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { flushSync } from "react-dom";
import { ApprovalSteps } from "@/components/approvals/approval-steps";
import type { PrintCompany } from "@/components/erp/print-doc";
import { ReasonDialog } from "@/components/erp/reason-dialog";
import { Activities, Attachments } from "@/components/erp/record-extras";
import { date, Facts, LineTable, Loaded, money, Panel, post, qty, Stat, Status, Td, useAction, useApi } from "@/components/erp/kit";
import { options, useLookups } from "@/components/erp/lookups";
import { WithCreate } from "@/components/erp/quick-create";
import { SupplierPaymentDialog } from "@/components/purchase/payment-dialog";
import { PurchaseOrderPrint } from "@/components/purchase/po-print";
import { PoDetailsDialog } from "@/components/purchase/po-terms";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { SelectField, TextAreaField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { approvalBlock, type ApprovalView } from "@/lib/approval-levels";
import { useSession } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { todayIso } from "@/lib/validation";
import { NUMBER } from "@/lib/form-check";
import { poTotals } from "@/lib/po-total";

interface Po {
  id: string;
  no: string;
  date: string;
  expectedDate: string | null;
  status: string;
  notes: string | null;
  cancelReason: string | null;
  vatPct: number;
  discount: number;
  transportCharge: number;
  prNo: string | null;
  prDate: string | null;
  deliveryPlace: string | null;
  partialDelivery: string | null;
  paymentTerms: string | null;
  tolerance: string | null;
  taxTerms: string | null;
  otherCondition: string | null;
  cc: string | null;
  supplier: { id: string; code: string; name: string; country: string | null; address: string | null; phone: string | null; email: string | null; paymentTerms: string | null };
  company: PrintCompany;
  giftOrder: { id: string; no: string; date: string; customer: { name: string } } | null;
  items: { id: string; lineNo: number; description: string; spec: string | null; packSize: string | null; product: { sku: string; unit: string }; landedCost: number; qty: number; unitCost: number; receivedQty: number; rejectedQty: number; damagedQty: number; outstandingQty: number; extraQty: number; giftOrderItem: { description: string } | null }[];
  receipts: { id: string; no: string; date: string; supplierRef: string | null; warehouse: { name: string }; items: { qty: number; rejectedQty: number; damagedQty: number; unitCost: number }[] }[];
  payments: { id: string; no: string; date: string; amount: number; method: string; reference: string | null; account: { name: string } | null }[];
  approvals: { id: string; action: string; decision: string; reason: string | null; userName: string; at: string }[];
  approval: ApprovalView | null;
  total: number;
  receivedValue: number;
  paid: number;
}

export default function PurchaseOrderPage() {
  const { id } = useParams<{ id: string }>();
  const state = useApi<Po>(`/api/purchase/orders/${id}`);
  return <Loaded state={state}>{(po) => <PoView po={po} reload={state.reload} />}</Loaded>;
}

function PoView({ po, reload }: { po: Po; reload: () => void }) {
  const { can, user } = useSession();
  const block = po.approval && user ? approvalBlock(po.approval, user) : null;
  // The first stage is the release by whoever gives the PO; then Accounts and the owner sign.
  const releasing = po.approval?.steps.find((s) => s.status === "PENDING")?.release;
  const { pending, act } = useAction();
  const [dialog, setDialog] = useState<null | "receive" | "reject" | "cancel" | "pay" | "details">(null);
  const [withVat, setWithVat] = useState(true);
  /** The paper has to be drawn before the browser prints it; the title is the name of the PDF. */
  const print = (vat: boolean) => {
    flushSync(() => setWithVat(vat));
    const title = document.title;
    document.title = `${po.no} ${vat ? "with VAT" : "without VAT"}`;
    window.addEventListener("afterprint", () => { document.title = title; }, { once: true });
    window.print();
  };
  const receivable = po.status === "ORDERED" || po.status === "PARTIALLY_RECEIVED";
  const sums = poTotals(po);
  const nothingReceived = po.items.every((i) => i.receivedQty === 0);
  const action = (name: string, body: unknown, msg: string) => act(name, () => post(`/api/purchase/orders/${po.id}/${name}`, body), msg).then(reload);

  return (
    <>
      <div className="print:hidden">
        <PageContainer>
          <PageHead
            title={po.no}
            indicator={<Status status={po.status} />}
            subtitle={`${po.supplier.name}${po.giftOrder ? ` · for ${po.giftOrder.no} (${po.giftOrder.customer.name})` : " · stock purchase"}`}
            actions={
              <>
                <Button onClick={() => print(true)}>
                  <Printer aria-hidden="true" className="size-3.5" />
                  PDF with VAT
                </Button>
                <Button onClick={() => print(false)}>
                  <Printer aria-hidden="true" className="size-3.5" />
                  PDF without VAT
                </Button>
                {po.status !== "CANCELLED" && can("purchase:edit") && (
                  <Button onClick={() => setDialog("details")}>
                    <Pencil aria-hidden="true" className="size-3.5" />
                    Edit details
                  </Button>
                )}
                {po.status === "PENDING_APPROVAL" && (po.approval ? !block : can("purchase:approve")) && (
                  <>
                    <Button onClick={() => setDialog("reject")}>
                      <X aria-hidden="true" className="size-3.5" />
                      Reject
                    </Button>
                    <Button variant="primary" loading={pending === "decide"} onClick={() => void action("decide", { approve: true }, releasing ? "Purchase order released" : "Approval saved")}>
                      <Check aria-hidden="true" className="size-3.5" />
                      {releasing ? "Release" : "Approve"}
                    </Button>
                  </>
                )}
                {receivable && can("purchase:edit") && (
                  <Button variant="primary" onClick={() => setDialog("receive")}>
                    <PackageOpen aria-hidden="true" className="size-3.5" />
                    Receive goods
                  </Button>
                )}
                {po.status !== "CANCELLED" && can("finance:create") && (
                  <Button onClick={() => setDialog("pay")}>
                    <Wallet aria-hidden="true" className="size-3.5" />
                    {po.receivedValue > 0 ? "Pay supplier" : "Pay advance"}
                  </Button>
                )}
                {(po.status === "PENDING_APPROVAL" || (po.status === "ORDERED" && nothingReceived)) && can("purchase:edit") && (
                  <Button variant="ghost" onClick={() => setDialog("cancel")}>
                    <Ban aria-hidden="true" className="size-3.5" />
                    Cancel PO
                  </Button>
                )}
              </>
            }
          />
          <div className="flex flex-col gap-4">
            {po.cancelReason && <p className="rounded border border-danger/30 bg-danger/10 px-3 py-2 text-[13px] text-danger">Cancelled: {po.cancelReason}</p>}
            {po.status === "PENDING_APPROVAL" && po.approval && (
              <div className="flex flex-col gap-2 rounded border border-line bg-surface p-3 text-[13px] shadow-xs">
                <span className="font-medium text-ink">{block ?? (releasing ? "Check the supplier, quantities and prices, then release this purchase order. Accounts and the owner approve it after you." : "This is waiting for your approval.")}</span>
                <ApprovalSteps approval={po.approval} />
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="PO value" value={money(po.total)} hint={sums.net !== sums.grand ? "With VAT, discount and transport" : undefined} />
              <Stat label="Received value" value={money(po.receivedValue)} hint="Accepted goods" />
              <Stat label="Paid" value={money(po.paid)} />
              <Stat label="Supplier due" value={money(po.receivedValue - po.paid)} tone={po.receivedValue - po.paid > 0.009 ? "warn" : undefined} hint={po.paid - po.receivedValue > 0.009 ? "Paid ahead of the goods" : "Received, not paid"} />
            </div>
            <Panel>
              <Facts
                items={[
                  ["Ordered By", po.company.name],
                  ["Supplier", po.supplier.name],
                  ["PO date", date(po.date)],
                  ["Expected", po.expectedDate ? date(po.expectedDate) : null],
                  ["Payment terms", po.paymentTerms ?? po.supplier.paymentTerms],
                  ["Goods", sums.net !== sums.grand && money(sums.net)],
                  ["VAT", po.vatPct > 0 ? `${money(sums.vat)} (${po.vatPct}%)` : "0%. Set it in Edit details"],
                  ["Discount", po.discount > 0 && money(po.discount)],
                  ["Transport charge", po.transportCharge > 0 && money(po.transportCharge)],
                  ["Sales order", po.giftOrder && <Link key="o" href={`/gifts/orders/${po.giftOrder.id}`} className="text-accent-strong hover:underline">{po.giftOrder.no}</Link>],
                  ["Notes", po.notes],
                ]}
              />
            </Panel>
            <Panel title="Items" flush>
              <LineTable head={["#", "Item", "Ordered", "Unit cost", "Accepted", "Rejected", "Damaged", "Outstanding", "Amount"]}>
                {po.items.map((i) => (
                  <tr key={i.id}>
                    <Td className="text-ink-faint">{i.lineNo}</Td>
                    <Td>{i.description}</Td>
                    <Td num>{qty(i.qty)}</Td>
                    <Td num>{money(i.unitCost)}</Td>
                    <Td num className="text-success">{qty(i.receivedQty)}{i.extraQty > 0 && <span className="block text-xs text-ink-faint">{qty(i.extraQty)} extra</span>}</Td>
                    <Td num className={i.rejectedQty ? "text-danger" : "text-ink-faint"}>{qty(i.rejectedQty)}</Td>
                    <Td num className={i.damagedQty ? "text-danger" : "text-ink-faint"}>{qty(i.damagedQty)}</Td>
                    <Td num className="font-semibold">{qty(i.outstandingQty)}</Td>
                    <Td num>{money(i.qty * i.unitCost)}</Td>
                  </tr>
                ))}
              </LineTable>
            </Panel>
            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title="Goods receipts" flush>
                {po.receipts.length === 0 ? (
                  <p className="p-4 text-[13px] text-ink-faint">Nothing received yet.</p>
                ) : (
                  <LineTable head={["GRN", "Date", "Warehouse", "Accepted", "Value"]}>
                    {po.receipts.map((r) => (
                      <tr key={r.id}>
                        <Td className="font-mono text-xs">{r.no}{r.supplierRef && <span className="block font-sans text-ink-faint">Ref {r.supplierRef}</span>}</Td>
                        <Td>{date(r.date)}</Td>
                        <Td>{r.warehouse.name}</Td>
                        <Td num>{qty(r.items.reduce((t, i) => t + i.qty, 0))}</Td>
                        <Td num>{money(r.items.reduce((t, i) => t + i.qty * i.unitCost, 0))}</Td>
                      </tr>
                    ))}
                  </LineTable>
                )}
              </Panel>
              <Panel title="Payments" flush>
                {po.payments.length === 0 ? (
                  <p className="p-4 text-[13px] text-ink-faint">No payments against this PO.</p>
                ) : (
                  <LineTable head={["Payment", "Date", "From account", "Amount"]}>
                    {po.payments.map((p) => (
                      <tr key={p.id}>
                        <Td><Link href={`/purchase/payments/${p.id}`} className="font-mono text-xs font-semibold text-accent-strong hover:underline">{p.no}</Link></Td>
                        <Td>{date(p.date)}</Td>
                        <Td>{p.account ? `${p.account.name} (−)` : "—"}{p.reference && <span className="block text-xs text-ink-faint">{p.reference}</span>}</Td>
                        <Td num>{money(p.amount)}</Td>
                      </tr>
                    ))}
                  </LineTable>
                )}
              </Panel>
              {po.approvals.length > 0 && (
                <Panel title="Approvals" className="lg:col-span-2">
                  <ol className="flex flex-col gap-1.5 text-[13px]">
                    {po.approvals.map((a) => (
                      <li key={a.id}>
                        <span className="font-medium">{a.userName}</span> {a.decision.toLowerCase()} · <span className="text-ink-faint">{formatDateTime(a.at)}</span>
                        {a.reason && <span className="block text-ink-muted">“{a.reason}”</span>}
                      </li>
                    ))}
                  </ol>
                </Panel>
              )}
              <Attachments entityType="PURCHASE_ORDER" entityId={po.id} />
              <Activities entityType="PURCHASE_ORDER" entityId={po.id} />
            </div>
          </div>
        </PageContainer>
      </div>

      <PurchaseOrderPrint po={po} withVat={withVat} />

      {dialog === "details" && <PoDetailsDialog po={po} onClose={(saved) => { setDialog(null); if (saved) reload(); }} />}
      {dialog === "receive" && <ReceiveDialog po={po} onClose={(saved) => { setDialog(null); if (saved) reload(); }} />}
      {dialog === "pay" && <SupplierPaymentDialog supplierId={po.supplier.id} poId={po.id} amount={String(Math.max(0, po.receivedValue - po.paid) || "")} onClose={(saved) => { setDialog(null); if (saved) reload(); }} />}
      {dialog === "reject" && <ReasonDialog title={`Reject ${po.no}`} label="Why is it rejected?" confirm="Reject" onClose={(reason) => { setDialog(null); if (reason) void action("decide", { approve: false, reason }, "Purchase order rejected"); }} />}
      {dialog === "cancel" && <ReasonDialog title={`Cancel ${po.no}`} label="Why is it cancelled?" confirm="Cancel PO" onClose={(reason) => { setDialog(null); if (reason) void action("cancel", { reason }, "Purchase order cancelled"); }} />}
    </>
  );
}

/** GRN: accepted quantity goes into stock; rejected and damaged are recorded and stay outstanding. */
function ReceiveDialog({ po, onClose }: { po: Po; onClose: (saved: boolean) => void }) {
  const lookups = useLookups();
  const { pending, act } = useAction();
  const [f, setF] = useState({ date: todayIso(), warehouseId: "", supplierRef: "", notes: "" });
  const warehouseId = f.warehouseId || lookups?.warehouses[0]?.id || "";
  const open = po.items.filter((i) => i.outstandingQty > 0);
  const [rows, setRows] = useState<Record<string, { qty: string; rejectedQty: string; damagedQty: string; unitCost: string; extraFree: boolean }>>(() =>
    Object.fromEntries(open.map((i) => [i.id, { qty: String(i.outstandingQty), rejectedQty: "0", damagedQty: "0", unitCost: String(i.landedCost), extraFree: false }])),
  );
  const set = (id: string, p: Partial<(typeof rows)[string]>) => setRows((r) => ({ ...r, [id]: { ...r[id], ...p } }));
  const cell = "h-9 w-20 rounded border border-line-strong bg-surface px-2 text-right text-[13px] tabular-nums";
  return (
    <Dialog
      open
      size="2xl"
      title={`Receive goods — ${po.no}`}
      description="Only accepted goods go into stock and are owed to the supplier. You can accept more than was ordered. Goods for a sales order are reserved for it. The cost includes the VAT, discount and transport of the purchase order."
      onClose={() => onClose(false)}
      onSubmit={async (e) => {
        e.preventDefault();
        const items = open.map((i) => ({ poItemId: i.id, qty: Number(rows[i.id].qty) || 0, rejectedQty: Number(rows[i.id].rejectedQty) || 0, damagedQty: Number(rows[i.id].damagedQty) || 0, unitCost: rows[i.id].unitCost, extraFree: rows[i.id].extraFree })).filter((i) => i.qty + i.rejectedQty + i.damagedQty > 0);
        if (await act("save", () => post(`/api/purchase/orders/${po.id}/receive`, { ...f, warehouseId, items }), "Goods received")) onClose(true);
      }}
      footer={
        <>
          <Button onClick={() => onClose(false)}>Cancel</Button>
          <Button type="submit" variant="primary" loading={pending === "save"}>
            Save goods receipt
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <FieldGrid className="lg:grid-cols-3">
          <WithCreate kind="warehouse" onCreated={(id) => setF({ ...f, warehouseId: id })}>
            <SelectField label="Into warehouse" required value={warehouseId} options={options(lookups?.warehouses)} onChange={(e) => setF({ ...f, warehouseId: e.target.value })} />
          </WithCreate>
          <TextField label="Date" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          <TextField label="Supplier challan / bill no." value={f.supplierRef} onChange={(e) => setF({ ...f, supplierRef: e.target.value })} />
          <TextAreaField label="Notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={1} className="lg:col-span-3" />
        </FieldGrid>
        <LineTable head={["Item", "Outstanding", "Accepted", "Rejected", "Damaged", "Landed unit cost *"]}>
          {open.map((i) => (
            <tr key={i.id}>
              <Td>
                {i.description}
                {Number(rows[i.id].qty) > i.outstandingQty && (
                  <span className="mt-1 block text-xs text-warning">
                    {qty(Number(rows[i.id].qty) - i.outstandingQty)} more than ordered.
                    <label className="mt-1 flex items-center gap-1.5 text-ink">
                      <input type="checkbox" checked={rows[i.id].extraFree} onChange={(e) => set(i.id, { extraFree: e.target.checked })} />
                      The supplier gives the extra free
                    </label>
                  </span>
                )}
              </Td>
              <Td num>{qty(i.outstandingQty)}</Td>
              <Td><input aria-label={`Accepted ${i.description}`} inputMode="decimal" className={cell} value={rows[i.id].qty} onChange={(e) => set(i.id, { qty: e.target.value })} /></Td>
              <Td><input aria-label={`Rejected ${i.description}`} inputMode="decimal" className={cell} value={rows[i.id].rejectedQty} onChange={(e) => set(i.id, { rejectedQty: e.target.value })} /></Td>
              <Td><input aria-label={`Damaged ${i.description}`} inputMode="decimal" className={cell} value={rows[i.id].damagedQty} onChange={(e) => set(i.id, { damagedQty: e.target.value })} /></Td>
              <Td><input aria-label={`Unit cost ${i.description}`} required {...NUMBER} inputMode="decimal" className={`${cell} w-28`} value={rows[i.id].unitCost} onChange={(e) => set(i.id, { unitCost: e.target.value })} /></Td>
            </tr>
          ))}
        </LineTable>
      </div>
    </Dialog>
  );
}
