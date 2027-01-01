"use client";

import { Ban, Printer, ReceiptText, Send, Undo2 } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { PrintDoc, PrintTable, type PrintCompany } from "@/components/erp/print-doc";
import { ReasonDialog } from "@/components/erp/reason-dialog";
import { Activities, Attachments } from "@/components/erp/record-extras";
import { date, Facts, LineTable, Loaded, money, Panel, pct, post, qty, Stat, Status, Td, useAction, useApi } from "@/components/erp/kit";
import { options, useLookups } from "@/components/erp/lookups";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button, buttonClasses } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { SelectField, TextAreaField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { useSession } from "@/lib/auth/session";
import { todayIso } from "@/lib/validation";

interface Invoice {
  id: string;
  no: string;
  date: string;
  dueDate: string | null;
  status: string;
  subtotal: number;
  discount: number;
  vatPct: number;
  vatAmount: number;
  total: number;
  notes: string | null;
  cancelReason: string | null;
  billNo: string | null;
  billSubmittedAt: string | null;
  customer: { id: string; name: string; billingAddress: string | null; binNo: string | null; phone: string | null };
  company: PrintCompany;
  order: { id: string; no: string; customerPoNo: string | null };
  items: { id: string; orderItemId: string; description: string; qty: number; unitPrice: number; amount: number; orderItem: { lineNo: number; product: { unit: string } } }[];
  allocations: { id: string; date: string; amount: number; receipt: { id: string; no: string; method: string; reference: string | null } }[];
  creditNotes: { id: string; no: string; date: string; total: number; reason: string }[];
  paid: number;
  credited: number;
  outstanding: number;
  cancellable: boolean;
  impact: { entry: { id: string; no: string; lines: { id: string; debit: number; credit: number; account: { code: string; name: string } }[] } | null; orderTotal: number; invoiced: number; toInvoice: number; customerDue: number };
  approvals: { id: string; action: string; reason: string | null; userName: string }[];
}

export default function InvoicePage() {
  const { id } = useParams<{ id: string }>();
  const state = useApi<Invoice>(`/api/finance/invoices/${id}`);
  return <Loaded state={state}>{(inv) => <InvoiceView inv={inv} reload={state.reload} />}</Loaded>;
}

function InvoiceView({ inv, reload }: { inv: Invoice; reload: () => void }) {
  const { can } = useSession();
  const { pending, act } = useAction();
  const [dialog, setDialog] = useState<null | "cancel" | "credit">(null);
  const live = inv.status !== "CANCELLED";

  return (
    <>
      <div className="print:hidden">
        <PageContainer>
          <PageHead
            title={inv.no}
            indicator={<Status status={inv.status} />}
            subtitle={`${inv.customer.name} · by ${inv.company.name} · order ${inv.order.no}`}
            actions={
              <>
                <Button onClick={() => window.print()}>
                  <Printer aria-hidden="true" className="size-3.5" />
                  Print / PDF
                </Button>
                {live && (
                  <Link href={`/gifts/bills/${inv.id}`} className={buttonClasses(inv.billSubmittedAt ? "secondary" : "primary")}>
                    <Send aria-hidden="true" className="size-3.5" />
                    {inv.billSubmittedAt ? "Bill" : "Submit bill"}
                  </Link>
                )}
                {live && inv.outstanding > 0 && can("finance:create") && (
                  <Link href={`/finance/receipts?customerId=${inv.customer.id}&invoiceId=${inv.id}`} className={buttonClasses(inv.billSubmittedAt ? "primary" : "secondary")}>
                    <ReceiptText aria-hidden="true" className="size-3.5" />
                    Record payment
                  </Link>
                )}
                {live && inv.credited < inv.total && can("finance:approve") && (
                  <Button onClick={() => setDialog("credit")}>
                    <Undo2 aria-hidden="true" className="size-3.5" />
                    Credit note
                  </Button>
                )}
                {inv.cancellable && can("finance:approve") && (
                  <Button variant="ghost" loading={pending === "cancel"} onClick={() => setDialog("cancel")}>
                    <Ban aria-hidden="true" className="size-3.5" />
                    Cancel invoice
                  </Button>
                )}
              </>
            }
          />
          <div className="flex flex-col gap-4">
            {inv.cancelReason && <p className="rounded border border-danger/30 bg-danger/10 px-3 py-2 text-[13px] text-danger">Cancelled and reversed in the ledger: {inv.cancelReason}</p>}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Total" value={money(inv.total)} hint={inv.vatAmount ? `incl. VAT ${money(inv.vatAmount)}` : undefined} />
              <Stat label="Received" value={money(inv.paid)} />
              <Stat label="Credited" value={money(inv.credited)} />
              <Stat label="Open" value={money(inv.outstanding)} tone={inv.outstanding > 0 ? "warn" : "good"} hint={inv.dueDate ? `Due ${date(inv.dueDate)}` : undefined} />
            </div>
            <Panel>
              <Facts
                items={[
                  ["Customer", inv.customer.name],
                  ["Invoice date", date(inv.date)],
                  ["Due date", inv.dueDate ? date(inv.dueDate) : null],
                  ["Order", <Link key="o" href={`/gifts/orders/${inv.order.id}`} className="text-accent-strong hover:underline">{inv.order.no}</Link>],
                  ["Customer PO", inv.order.customerPoNo],
                  ["Bill", live ? <Link key="b" href={`/gifts/bills/${inv.id}`} className="text-accent-strong hover:underline">{inv.billNo ?? "Not made yet"}{inv.billSubmittedAt ? ` · submitted ${date(inv.billSubmittedAt)}` : inv.billNo ? " · not submitted" : ""}</Link> : null],
                  ["Approvals", inv.approvals.length ? inv.approvals.map((a) => `${a.action} by ${a.userName}${a.reason ? `: ${a.reason}` : ""}`).join(" · ") : null],
                  ["Notes", inv.notes],
                ]}
              />
            </Panel>
            {live && (
              <Panel title="Impact of this invoice" flush>
                <div className="p-4">
                  <Facts
                    items={[
                      ["Order value", money(inv.impact.orderTotal)],
                      ["Invoiced on the order", `${money(inv.impact.invoiced)} (${pct(inv.impact.orderTotal ? (inv.impact.invoiced / inv.impact.orderTotal) * 100 : 0)})`],
                      ["Still to invoice", money(inv.impact.toInvoice)],
                      ["Customer owes now, all invoices", money(inv.impact.customerDue)],
                    ]}
                  />
                </div>
                {inv.impact.entry && (
                  <LineTable head={[<Link key="j" href={`/finance/journals/${inv.impact.entry.id}`} className="hover:underline">Ledger entry {inv.impact.entry.no}</Link>, "Debit", "Credit"]}>
                    {inv.impact.entry.lines.map((l) => (
                      <tr key={l.id}>
                        <Td>{l.account.name}</Td>
                        <Td num>{l.debit ? money(l.debit) : "—"}</Td>
                        <Td num>{l.credit ? money(l.credit) : "—"}</Td>
                      </tr>
                    ))}
                  </LineTable>
                )}
              </Panel>
            )}
            <Panel title="Items" flush>
              <LineTable head={["#", "Item", "Qty", "Unit price", "Amount"]}>
                {inv.items.map((i) => (
                  <tr key={i.id}>
                    <Td className="text-ink-faint">{i.orderItem.lineNo}</Td>
                    <Td>{i.description}</Td>
                    <Td num>{qty(i.qty)}</Td>
                    <Td num>{money(i.unitPrice)}</Td>
                    <Td num>{money(i.amount)}</Td>
                  </tr>
                ))}
              </LineTable>
            </Panel>
            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title="Payments applied" flush>
                {inv.allocations.length === 0 ? (
                  <p className="p-4 text-[13px] text-ink-faint">No payments yet.</p>
                ) : (
                  <LineTable head={["Receipt", "Date", "Method", "Amount"]}>
                    {inv.allocations.map((a) => (
                      <tr key={a.id}>
                        <Td className="font-mono text-xs">{a.receipt.no}</Td>
                        <Td>{date(a.date)}</Td>
                        <Td>{a.receipt.method.charAt(0) + a.receipt.method.slice(1).toLowerCase().replace("_", " ")}{a.receipt.reference ? ` · ${a.receipt.reference}` : ""}{a.amount < 0 ? " · freed by a credit note" : ""}</Td>
                        <Td num>{money(a.amount)}</Td>
                      </tr>
                    ))}
                  </LineTable>
                )}
              </Panel>
              <Panel title="Credit notes" flush>
                {inv.creditNotes.length === 0 ? (
                  <p className="p-4 text-[13px] text-ink-faint">None.</p>
                ) : (
                  <LineTable head={["Credit note", "Date", "Reason", "Amount"]}>
                    {inv.creditNotes.map((c) => (
                      <tr key={c.id}>
                        <Td className="font-mono text-xs">{c.no}</Td>
                        <Td>{date(c.date)}</Td>
                        <Td className="text-ink-muted">{c.reason}</Td>
                        <Td num>{money(c.total)}</Td>
                      </tr>
                    ))}
                  </LineTable>
                )}
              </Panel>
              <Attachments entityType="GIFT_INVOICE" entityId={inv.id} />
              <Activities entityType="GIFT_INVOICE" entityId={inv.id} />
            </div>
          </div>
        </PageContainer>
      </div>

      <PrintDoc
        company={inv.company}
        title="Invoice"
        meta={[
          ["Invoice no.", inv.no],
          ["Date", date(inv.date)],
          ["Due", inv.dueDate ? date(inv.dueDate) : "On receipt"],
          ["Order", inv.order.no],
          ...(inv.order.customerPoNo ? ([["Your PO", inv.order.customerPoNo]] as [string, string][]) : []),
        ]}
        party={{ name: inv.customer.name, lines: [inv.customer.billingAddress, inv.customer.binNo ? `BIN: ${inv.customer.binNo}` : null] }}
        partyLabel="Bill to"
        footer={inv.notes ? <p>{inv.notes}</p> : undefined}
      >
        <PrintTable
          head={["#", "Description", "Unit", "Qty", "Unit price (BDT)", "Amount (BDT)"]}
          numeric={[3, 4, 5]}
          rows={inv.items.map((i) => [i.orderItem.lineNo, i.description, i.orderItem.product.unit, qty(i.qty), money(i.unitPrice), money(i.amount)])}
          foot={[
            ["Subtotal", money(inv.subtotal)],
            ...(inv.discount ? ([["Discount", `− ${money(inv.discount)}`]] as [string, string][]) : []),
            ...(inv.vatAmount ? ([[`VAT ${inv.vatPct}%`, money(inv.vatAmount)]] as [string, string][]) : []),
            ["Total", money(inv.total)],
          ]}
        />
      </PrintDoc>

      {dialog === "cancel" && (
        <ReasonDialog
          title={`Cancel ${inv.no}`}
          label="Why is the invoice cancelled? It is reversed in the ledger, never deleted."
          confirm="Cancel invoice"
          onClose={async (reason) => {
            setDialog(null);
            if (reason) {
              await act("cancel", () => post(`/api/finance/invoices/${inv.id}/cancel`, { reason }), "Invoice cancelled");
              reload();
            }
          }}
        />
      )}
      {dialog === "credit" && <CreditNoteDialog inv={inv} onClose={(saved) => { setDialog(null); if (saved) reload(); }} />}
    </>
  );
}

/** Authorised credit against this invoice; returned goods go back into stock at their delivered cost. */
function CreditNoteDialog({ inv, onClose }: { inv: Invoice; onClose: (saved: boolean) => void }) {
  const lookups = useLookups();
  const { pending, act } = useAction();
  const [f, setF] = useState({ date: todayIso(), reason: "", warehouseId: "" });
  const [rows, setRows] = useState<Record<string, { qty: string; returnQty: string }>>({});
  const row = (id: string) => rows[id] ?? { qty: "0", returnQty: "0" };
  const setRow = (id: string, p: Partial<{ qty: string; returnQty: string }>) => setRows((r) => ({ ...r, [id]: { ...row(id), ...p } }));
  const net = inv.items.reduce((t, i) => t + (Number(row(i.orderItemId).qty) || 0) * i.unitPrice, 0);
  const total = net * (1 + inv.vatPct / 100);
  const returns = inv.items.some((i) => Number(row(i.orderItemId).returnQty) > 0);
  const cell = "h-9 w-20 rounded border border-line-strong bg-surface px-2 text-right text-[13px] tabular-nums";

  return (
    <Dialog
      open
      size="xl"
      title={`Credit note against ${inv.no}`}
      description={`Open amount ${money(inv.outstanding)}. What is credited above it was already paid: it is held as an advance of the customer and can be refunded from the receipt.`}
      onClose={() => onClose(false)}
      onSubmit={async (e) => {
        e.preventDefault();
        const items = inv.items.map((i) => ({ orderItemId: i.orderItemId, qty: Number(row(i.orderItemId).qty) || 0, returnQty: Number(row(i.orderItemId).returnQty) || 0 })).filter((i) => i.qty > 0);
        if (await act("save", () => post("/api/finance/credit-notes", { invoiceId: inv.id, ...f, warehouseId: f.warehouseId || null, items }), "Credit note posted")) onClose(true);
      }}
      footer={
        <>
          <Button onClick={() => onClose(false)}>Cancel</Button>
          <Button type="submit" variant="primary" loading={pending === "save"} disabled={net <= 0 || total > inv.total - inv.credited + 0.009}>
            Post credit · {money(total)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <FieldGrid>
          <TextField label="Date" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          <SelectField label="Return goods to" required={returns} value={f.warehouseId} options={[{ value: "", label: returns ? "Choose a warehouse" : "No goods returned" }, ...options(lookups?.warehouses)]} onChange={(e) => setF({ ...f, warehouseId: e.target.value })} />
          <TextAreaField label="Reason" required value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} rows={2} className="md:col-span-2" />
        </FieldGrid>
        <LineTable head={["Item", "Invoiced", "Price", "Credit qty *", "Goods returned"]}>
          {inv.items.map((i) => (
            <tr key={i.id}>
              <Td>{i.description}</Td>
              <Td num>{qty(i.qty)}</Td>
              <Td num>{money(i.unitPrice)}</Td>
              <Td>
                <input aria-label={`Credit quantity of ${i.description}`} inputMode="decimal" className={cell} value={row(i.orderItemId).qty} onChange={(e) => setRow(i.orderItemId, { qty: e.target.value })} />
              </Td>
              <Td>
                <input aria-label={`Returned quantity of ${i.description}`} inputMode="decimal" className={cell} value={row(i.orderItemId).returnQty} onChange={(e) => setRow(i.orderItemId, { returnQty: e.target.value })} />
              </Td>
            </tr>
          ))}
        </LineTable>
      </div>
    </Dialog>
  );
}
