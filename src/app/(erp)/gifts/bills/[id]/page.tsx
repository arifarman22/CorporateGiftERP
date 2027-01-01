"use client";

import { FilePlus2, Pencil, Printer, ReceiptText, Send, Undo2 } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { PrintDoc, PrintTable, type PrintCompany } from "@/components/erp/print-doc";
import { ProofFiles, uploadFiles } from "@/components/erp/proof-files";
import { ReasonDialog } from "@/components/erp/reason-dialog";
import { Attachments } from "@/components/erp/record-extras";
import { date, Facts, LineTable, Loaded, money, Panel, post, qty, Stat, Status, Td, useAction, useApi } from "@/components/erp/kit";
import { Journey } from "@/components/gifts/journey";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button, buttonClasses } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { SelectField, TextAreaField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { takaInWords } from "@/lib/amount-words";
import { useSession } from "@/lib/auth/session";
import { BILL_METHODS, billMethodLabel } from "@/lib/bill-methods";
import { formatDateTime } from "@/lib/format";
import { toDateInput, todayIso } from "@/lib/validation";

interface Bill {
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
  billNo: string | null;
  billDate: string | null;
  billAttention: string | null;
  billNotes: string | null;
  billSubmittedAt: string | null;
  billMethod: string | null;
  billSubmittedBy: string | null;
  billReceivedBy: string | null;
  billReference: string | null;
  customer: { id: string; name: string; contactPerson: string | null; billingAddress: string | null; binNo: string | null; phone: string | null; creditDays: number };
  company: PrintCompany;
  order: { id: string; no: string; customerPoNo: string | null; customerPoDate: string | null; paymentTerms: string | null; creditDays: number | null; deliveries: { no: string; date: string }[] };
  items: { id: string; description: string; qty: number; unitPrice: number; amount: number; orderItem: { lineNo: number; product: { unit: string } } }[];
  paid: number;
  credited: number;
  outstanding: number;
  approvals: { id: string; action: string; reason: string | null; userName: string; at: string }[];
}

export default function BillPage() {
  const { id } = useParams<{ id: string }>();
  const state = useApi<Bill>(`/api/finance/invoices/${id}`);
  return <Loaded state={state}>{(b) => <BillView b={b} reload={state.reload} />}</Loaded>;
}

function BillView({ b, reload }: { b: Bill; reload: () => void }) {
  const { can } = useSession();
  const { act } = useAction();
  const [dialog, setDialog] = useState<null | "prepare" | "submit" | "withdraw">(null);
  const live = b.status !== "CANCELLED";
  const may = live && can("finance:create");
  const submitted = !!b.billSubmittedAt;
  const done = (saved: boolean) => {
    setDialog(null);
    if (saved) reload();
  };
  const next = !live
    ? undefined
    : !b.billNo
      ? { text: "make the bill. It gets its own number and date.", label: "Make bill", dialog: "prepare" as const }
      : !submitted
        ? { text: "print the bill, give it to the customer with the signed challan, then record who received it.", label: "Submit bill", dialog: "submit" as const }
        : { text: b.outstanding > 0 ? `the customer still has to pay ${money(b.outstanding)}${b.dueDate ? ` by ${date(b.dueDate)}` : ""}.` : "nothing; the bill is paid." };

  return (
    <>
      <div className="print:hidden">
        <PageContainer>
          <PageHead
            title={b.billNo ?? `Bill of ${b.no}`}
            indicator={live ? <Status status={submitted ? "SENT" : "DRAFT"} label={submitted ? "Submitted" : b.billNo ? "Not submitted" : "Not made"} /> : <Status status={b.status} />}
            subtitle={`${b.customer.name}${b.order.customerPoNo ? ` · PO ${b.order.customerPoNo}` : ""} · invoice ${b.no}`}
            actions={
              <>
                {b.billNo && live && (
                  <Button onClick={() => window.print()}>
                    <Printer aria-hidden="true" className="size-3.5" />
                    Print / PDF
                  </Button>
                )}
                {may && b.billNo && !submitted && (
                  <Button onClick={() => setDialog("prepare")}>
                    <Pencil aria-hidden="true" className="size-3.5" />
                    Edit bill
                  </Button>
                )}
                {may && submitted && (
                  <Button onClick={() => setDialog("withdraw")}>
                    <Undo2 aria-hidden="true" className="size-3.5" />
                    Take back submission
                  </Button>
                )}
                {may && submitted && b.outstanding > 0 && (
                  <Link href={`/finance/receipts?customerId=${b.customer.id}&invoiceId=${b.id}`} className={buttonClasses("primary")}>
                    <ReceiptText aria-hidden="true" className="size-3.5" />
                    Record payment
                  </Link>
                )}
              </>
            }
          />
          <div className="flex flex-col gap-4">
            {!live && <p className="rounded border border-danger/30 bg-danger/10 px-3 py-2 text-[13px] text-danger">The invoice is cancelled, so this bill no longer counts.</p>}
            {live && (
              <Journey
                steps={[
                  { label: "Invoice", done: true, detail: b.no, href: `/gifts/invoices/${b.id}` },
                  { label: "Bill made", done: !!b.billNo, detail: b.billDate ? date(b.billDate) : undefined },
                  { label: "Submitted", done: submitted, detail: b.billSubmittedAt ? date(b.billSubmittedAt) : undefined },
                  { label: "Paid", done: b.outstanding <= 0, detail: b.paid > 0 && b.outstanding > 0 ? `${money(b.outstanding)} due` : undefined },
                ]}
                next={next?.text}
                action={
                  may && next?.dialog ? (
                    <Button variant="primary" onClick={() => setDialog(next.dialog!)}>
                      {next.dialog === "prepare" ? <FilePlus2 aria-hidden="true" className="size-3.5" /> : <Send aria-hidden="true" className="size-3.5" />}
                      {next.label}
                    </Button>
                  ) : undefined
                }
              />
            )}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Bill amount" value={money(b.total)} hint={b.vatAmount ? `incl. VAT ${money(b.vatAmount)}` : undefined} />
              <Stat label="Received" value={money(b.paid)} />
              <Stat label="Credited" value={money(b.credited)} />
              <Stat label="Still to pay" value={money(b.outstanding)} tone={b.outstanding > 0 ? "warn" : "good"} hint={b.dueDate ? `Due ${date(b.dueDate)}` : undefined} />
            </div>
            <Panel title="Submission">
              <Facts
                items={[
                  ["Bill date", b.billDate ? date(b.billDate) : null],
                  ["Attention", b.billAttention],
                  ["Submitted on", b.billSubmittedAt ? date(b.billSubmittedAt) : null],
                  ["How", billMethodLabel(b.billMethod)],
                  ["Submitted by", b.billSubmittedBy],
                  ["Received by", b.billReceivedBy],
                  ["Customer's receiving no.", b.billReference],
                  ["Payment due", b.dueDate ? date(b.dueDate) : null],
                  ["Order", <Link key="o" href={`/gifts/orders/${b.order.id}`} className="text-accent-strong hover:underline">{b.order.no}</Link>],
                  ["Customer PO", b.order.customerPoNo && `${b.order.customerPoNo}${b.order.customerPoDate ? ` · ${date(b.order.customerPoDate)}` : ""}`],
                  ["Delivery challans", b.order.deliveries.map((d) => d.no).join(", ")],
                  ["Note on the bill", b.billNotes],
                ]}
              />
            </Panel>
            <Panel title="Items on the bill" flush>
              <LineTable head={["#", "Item", "Qty", "Unit price", "Amount"]}>
                {b.items.map((i, n) => (
                  <tr key={i.id}>
                    <Td className="text-ink-faint">{n + 1}</Td>
                    <Td>{i.description}</Td>
                    <Td num>{qty(i.qty)}</Td>
                    <Td num>{money(i.unitPrice)}</Td>
                    <Td num>{money(i.amount)}</Td>
                  </tr>
                ))}
              </LineTable>
            </Panel>
            <div className="grid gap-4 lg:grid-cols-2">
              <Attachments entityType="GIFT_INVOICE" entityId={b.id} />
              <Panel title="History">
                {b.approvals.length === 0 ? (
                  <p className="text-[13px] text-ink-faint">Nothing recorded yet.</p>
                ) : (
                  <ol className="flex flex-col gap-1.5 text-[13px]">
                    {b.approvals.map((a) => (
                      <li key={a.id}>
                        <span className="font-medium">{a.action}</span> by {a.userName} · <span className="text-ink-faint">{formatDateTime(a.at)}</span>
                        {a.reason && <span className="block text-ink-muted">{a.reason}</span>}
                      </li>
                    ))}
                  </ol>
                )}
              </Panel>
            </div>
          </div>
        </PageContainer>
      </div>

      {b.billNo && live && <BillPrint b={b} />}
      {dialog === "prepare" && <PrepareDialog b={b} onClose={done} />}
      {dialog === "submit" && <SubmitDialog b={b} onClose={done} />}
      {dialog === "withdraw" && (
        <ReasonDialog
          title={`Take back ${b.billNo}`}
          label="Why? For example: the customer returned it for a correction. The bill keeps its number."
          confirm="Take back"
          onClose={async (reason) => {
            setDialog(null);
            if (reason && (await act("withdraw", () => post(`/api/finance/invoices/${b.id}/bill/withdraw`, { reason }), "Submission taken back"))) reload();
          }}
        />
      )}
    </>
  );
}

/** The bill on paper: what was supplied against which PO and challan, what is to be paid and by when. */
function BillPrint({ b }: { b: Bill }) {
  const challans = b.order.deliveries.map((d) => `${d.no} (${date(d.date)})`).join(", ");
  return (
    <PrintDoc
      company={b.company}
      title="Bill"
      meta={[
        ["Bill no.", b.billNo],
        ["Bill date", date(b.billDate)],
        ["Invoice no.", b.no],
        ["Order no.", b.order.no],
        ...(b.order.customerPoNo ? ([["Your PO no.", b.order.customerPoNo]] as [string, string][]) : []),
        ...(b.order.customerPoNo && b.order.customerPoDate ? ([["Your PO date", date(b.order.customerPoDate)]] as [string, string][]) : []),
      ]}
      party={{ name: b.customer.name, lines: [b.billAttention && `Attention: ${b.billAttention}`, b.customer.billingAddress, b.customer.binNo ? `BIN: ${b.customer.binNo}` : null] }}
      partyLabel="To"
      footer={
        <div className="flex flex-col gap-2">
          <p>
            <b>In words:</b> {takaInWords(b.outstanding)}
          </p>
          {b.dueDate && (
            <p>
              <b>Payment due by:</b> {date(b.dueDate)}
            </p>
          )}
          {b.order.paymentTerms && (
            <p className="whitespace-pre-line">
              <b>Payment terms:</b> {b.order.paymentTerms}
            </p>
          )}
          <p>Please pay by A/C payee cheque or bank transfer in favour of &ldquo;{b.company.name}&rdquo;.</p>
          {b.billNotes && <p className="whitespace-pre-line">{b.billNotes}</p>}
        </div>
      }
      signatures={["Prepared by", "Authorised signature", "Received by (name, seal and date)"]}
    >
      <p className="mb-3">
        <b>Subject: Bill for the supply of goods{b.order.customerPoNo ? ` against PO ${b.order.customerPoNo}` : ""}</b>
        {challans && <span className="block">Delivery challan: {challans}</span>}
      </p>
      <PrintTable
        head={["Sl.", "Description of goods", "Unit", "Quantity", "Rate (BDT)", "Amount (BDT)"]}
        numeric={[3, 4, 5]}
        rows={b.items.map((i, n) => [n + 1, i.description, i.orderItem.product.unit, qty(i.qty), money(i.unitPrice), money(i.amount)])}
        foot={[
          ["Subtotal", money(b.subtotal)],
          ...(b.discount ? ([["Less discount", `− ${money(b.discount)}`]] as [string, string][]) : []),
          ...(b.vatAmount ? ([[`VAT ${b.vatPct}%`, money(b.vatAmount)]] as [string, string][]) : []),
          ["Total bill", money(b.total)],
          ...(b.paid ? ([["Less already received", `− ${money(b.paid)}`]] as [string, string][]) : []),
          ...(b.credited ? ([["Less credit note", `− ${money(b.credited)}`]] as [string, string][]) : []),
          ...(b.paid || b.credited ? ([["Amount to pay", money(b.outstanding)]] as [string, string][]) : []),
        ]}
      />
    </PrintDoc>
  );
}

function DialogButtons({ busy, label, onClose }: { busy: boolean; label: string; onClose: (saved: boolean) => void }) {
  return (
    <>
      <Button onClick={() => onClose(false)}>Cancel</Button>
      <Button type="submit" variant="primary" loading={busy}>
        {label}
      </Button>
    </>
  );
}

function PrepareDialog({ b, onClose }: { b: Bill; onClose: (saved: boolean) => void }) {
  const { pending, act } = useAction();
  const [f, setF] = useState({ date: toDateInput(b.billDate) || (todayIso() > toDateInput(b.date) ? todayIso() : toDateInput(b.date)), attention: b.billAttention ?? b.customer.contactPerson ?? "", notes: b.billNotes ?? "" });
  return (
    <Dialog
      open
      title={b.billNo ? `Edit ${b.billNo}` : "Make bill"}
      description={`Amounts come from invoice ${b.no}.`}
      onClose={() => onClose(false)}
      onSubmit={async (e) => {
        e.preventDefault();
        if (await act("save", () => post(`/api/finance/invoices/${b.id}/bill/prepare`, f), b.billNo ? "Bill saved" : "Bill made")) onClose(true);
      }}
      footer={<DialogButtons busy={pending === "save"} label={b.billNo ? "Save" : "Make bill"} onClose={onClose} />}
    >
      <FieldGrid>
        <TextField label="Bill date" type="date" required min={toDateInput(b.date)} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        <TextField label="Attention" value={f.attention} onChange={(e) => setF({ ...f, attention: e.target.value })} hint="Person or department, e.g. Accounts Department" />
        <TextAreaField label="Note on the bill" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={3} className="md:col-span-2" hint="Printed below the amounts, for example the bank account to pay into" />
      </FieldGrid>
    </Dialog>
  );
}

function SubmitDialog({ b, onClose }: { b: Bill; onClose: (saved: boolean) => void }) {
  const { user, can } = useSession();
  const { pending, act } = useAction();
  const [f, setF] = useState({ date: todayIso(), method: "BY_HAND", submittedBy: user?.name ?? "", receivedBy: "", reference: "", dueDate: toDateInput(b.dueDate) });
  const [files, setFiles] = useState<File[]>([]);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const days = b.order.creditDays ?? b.customer.creditDays;
  const fromSubmission = f.date ? new Date(Date.parse(f.date) + days * 86_400_000).toISOString().slice(0, 10) : "";
  return (
    <Dialog
      open
      size="lg"
      title={`Submit ${b.billNo}`}
      description={`Record that ${b.customer.name} has the bill of ${money(b.total)}.`}
      onClose={() => onClose(false)}
      onSubmit={async (e) => {
        e.preventDefault();
        const saved = await act("save", () => post(`/api/finance/invoices/${b.id}/bill/submit`, { ...f, dueDate: f.dueDate || null }), "Bill submitted");
        if (!saved) return;
        // The submission is saved; a file that fails can be added on the page.
        if (files.length) await act("files", () => uploadFiles("GIFT_INVOICE", b.id, files));
        onClose(true);
      }}
      footer={<DialogButtons busy={pending !== null} label="Submit bill" onClose={onClose} />}
    >
      <FieldGrid>
        <TextField label="Submitted on" type="date" required min={toDateInput(b.billDate)} max={todayIso()} value={f.date} onChange={(e) => set({ date: e.target.value })} />
        <SelectField label="How" required value={f.method} options={[...BILL_METHODS]} onChange={(e) => set({ method: e.target.value })} />
        <TextField label="Submitted by" required value={f.submittedBy} onChange={(e) => set({ submittedBy: e.target.value })} hint="Our person who gave it" />
        <TextField label="Received by" value={f.receivedBy} onChange={(e) => set({ receivedBy: e.target.value })} hint="The customer's person who took it" />
        <TextField label="Customer's receiving no." value={f.reference} onChange={(e) => set({ reference: e.target.value })} />
        <div className="flex flex-col items-start gap-1.5">
          <TextField label="Payment due" type="date" min={f.date} value={f.dueDate} onChange={(e) => set({ dueDate: e.target.value })} className="w-full" />
          {fromSubmission && f.dueDate !== fromSubmission && (
            <Button size="sm" onClick={() => set({ dueDate: fromSubmission })}>
              {days} days from the submission
            </Button>
          )}
        </div>
        {can("finance:edit") && (
          <div className="md:col-span-2">
            <ProofFiles onChange={setFiles} label="Signed copy of the bill" hint="Photo or scan with the customer's receipt." />
          </div>
        )}
      </FieldGrid>
    </Dialog>
  );
}
