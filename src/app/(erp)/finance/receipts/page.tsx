"use client";

import { Link2, Plus } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { chosenCompany, CompanyField, type CompanyName } from "@/components/erp/company-field";
import { date, humanize, LineTable, ListPage, money, Num, PoCell, post, Td, useAction } from "@/components/erp/kit";
import { options, useLookups, usualAccount } from "@/components/erp/lookups";
import { MoneyFields } from "@/components/erp/money-fields";
import { ProofFiles, uploadFiles } from "@/components/erp/proof-files";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { SearchSelectField, SelectField, TextAreaField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { apiRequest } from "@/lib/api/client";
import { useSession } from "@/lib/auth/session";
import { todayIso } from "@/lib/validation";
import { NUMBER, plainNumber, POSITIVE } from "@/lib/form-check";
import { round2 } from "@/lib/money";
import { type OrderPos, poNumbers } from "@/lib/po-numbers";

interface Row {
  id: string;
  no: string;
  date: string;
  /** With the tax kept back. */
  amount: number;
  vatKept: number;
  aitKept: number;
  method: string;
  account: { name: string } | null;
  reference: string | null;
  applied: number;
  unapplied: number;
  customer: { id: string; name: string };
  company: CompanyName;
  giftOrder: OrderPos | null;
  invoices: { id: string; no: string; order: OrderPos }[];
}
/** The customer POs the money is for. */
const posOf = (r: Row) => [...new Set([...poNumbers(r.giftOrder), ...r.invoices.flatMap((i) => poNumbers(i.order))])];

interface OpenItems {
  invoices: { id: string; no: string; company: CompanyName; date: string; dueDate: string | null; total: number; outstanding: number }[];
  advances: { id: string; no: string; company: CompanyName; date: string; unapplied: number }[];
}

function useOpenItems(customerId: string, version = 0) {
  const [items, setItems] = useState<{ of: string; data: OpenItems } | null>(null);
  useEffect(() => {
    if (!customerId) return;
    let cancelled = false;
    apiRequest<OpenItems>(`/api/finance/customers/${customerId}/open-items`).then((d) => !cancelled && setItems({ of: customerId, data: d }), () => undefined);
    return () => {
      cancelled = true;
    };
  }, [customerId, version]);
  return items?.of === customerId ? items.data : null;
}

export default function ReceiptsPage() {
  const { can } = useSession();
  const params = useSearchParams();
  const [dialog, setDialog] = useState<null | "receipt" | "apply">(params.get("customerId") ? "receipt" : null);
  return (
    <ListPage<Row>
      title="Customer receipts"
      subtitle="Money received, applied to one or more invoices. Anything not applied is held as a customer advance."
      endpoint="/api/finance/receipts"
      actions={(reload) =>
        can("finance:create") && (
          <>
            <Button onClick={() => setDialog("apply")}>
              <Link2 aria-hidden="true" className="size-3.5" />
              Apply advance
            </Button>
            <Button variant="primary" onClick={() => setDialog("receipt")}>
              <Plus aria-hidden="true" className="size-3.5" />
              New receipt
            </Button>
            {dialog === "receipt" && <ReceiptDialog customerId={params.get("customerId") ?? ""} invoiceId={params.get("invoiceId") ?? ""} onClose={(saved) => { setDialog(null); if (saved) reload(); }} />}
            {dialog === "apply" && <ApplyDialog onClose={(saved) => { setDialog(null); if (saved) reload(); }} />}
          </>
        )
      }
      poOf={posOf}
      rowHref={(r) => `/finance/receipts/${r.id}`}
      rowLabel={(r) => r.no}
      searchText={(r) => `${r.no} ${r.customer.name} ${r.company.name} ${r.reference ?? ""} ${r.invoices.map((i) => i.no).join(" ")}`}
      columns={[
        { id: "no", header: "Receipt", cell: (r) => <span className="font-mono text-xs font-semibold">{r.no}</span>, sortValue: (r) => r.no },
        { id: "date", header: "Date", cell: (r) => date(r.date), sortValue: (r) => r.date },
        { id: "customer", header: "Customer", cell: (r) => r.customer.name, sortValue: (r) => r.customer.name },
        { id: "company", header: "Received by", cell: (r) => r.company.name, sortValue: (r) => r.company.name, hideBelow: "lg" },
        { id: "method", header: "Method", cell: (r) => `${humanize(r.method)}${r.reference ? ` · ${r.reference}` : ""}`, hideBelow: "md" },
        { id: "account", header: "Into account", cell: (r) => r.account?.name ?? "—", sortValue: (r) => r.account?.name ?? "", hideBelow: "md" },
        { id: "invoices", header: "Applied to", cell: (r) => <span className="font-mono text-xs text-ink-muted">{r.invoices.map((i) => i.no).join(", ") || "—"}</span>, hideBelow: "lg" },
        { id: "po", header: "PO number", cell: (r) => <PoCell pos={posOf(r)} />, sortValue: (r) => posOf(r)[0] ?? "", hideBelow: "md" },
        { id: "kept", header: "VAT + AIT kept", cell: (r) => <Num tone={r.vatKept + r.aitKept > 0 ? undefined : "muted"}>{money(r.vatKept + r.aitKept)}</Num>, sortValue: (r) => r.vatKept + r.aitKept, className: "text-right", hideBelow: "lg" },
        { id: "amount", header: "Amount", cell: (r) => <Num>{money(r.amount)}</Num>, sortValue: (r) => r.amount, className: "text-right" },
        { id: "unapplied", header: "Advance", cell: (r) => <Num tone={r.unapplied > 0 ? undefined : "muted"}>{money(r.unapplied)}</Num>, sortValue: (r) => r.unapplied, className: "text-right" },
      ]}
      footer={(rows) => ({ amount: <Num>{money(rows.reduce((t, r) => t + r.amount, 0))}</Num>, unapplied: <Num>{money(rows.reduce((t, r) => t + r.unapplied, 0))}</Num> })}
    />
  );
}

const num = (v: string) => Number(v) || 0;

function ReceiptDialog({ customerId: initialCustomer, invoiceId, onClose }: { customerId: string; invoiceId: string; onClose: (saved: boolean) => void }) {
  const lookups = useLookups();
  const { pending, act } = useAction();
  const [f, setF] = useState({ customerId: initialCustomer, companyId: "", date: todayIso(), amount: "", vatKept: "", aitKept: "", vatCertNo: "", aitCertNo: "", method: "BANK", accountId: "", reference: "", notes: "" });
  const [files, setFiles] = useState<File[]>([]);
  const items = useOpenItems(f.customerId);
  // One receipt is for one of our companies: that of the invoice we came from, or the only one with open invoices.
  const billing = [...new Set(items?.invoices.map((i) => i.company.id))];
  const from = items?.invoices.find((i) => i.id === invoiceId)?.company.id;
  const companyId = chosenCompany(lookups, f.companyId || from || (billing.length === 1 ? billing[0] : ""));
  const open = items && { ...items, invoices: items.invoices.filter((i) => i.company.id === companyId) };
  const elsewhere = (items?.invoices.length ?? 0) - (open?.invoices.length ?? 0);
  /** The split as typed; null = by itself, for whatever amount is entered. */
  const [typed, setAlloc] = useState<Record<string, string> | null>(null);
  /** What is settled: the money and the tax the customer paid to the government for us. */
  const kept = round2(num(f.vatKept) + num(f.aitKept));
  const amount = round2(num(f.amount) + kept);
  const alloc = typed ?? autoAllocate(amount);
  const applied = Object.values(alloc).reduce((t, v) => t + (Number(v) || 0), 0);
  const tooMuch = amount > 0 && applied > amount + 0.009;

  /** Oldest invoices first (or the one we came from). */
  function autoAllocate(total: number) {
    if (!open) return {};
    let left = total;
    const ordered = [...open.invoices].sort((a, b) => (a.id === invoiceId ? -1 : b.id === invoiceId ? 1 : 0));
    const next: Record<string, string> = {};
    for (const inv of ordered) {
      const take = Math.min(left, inv.outstanding);
      next[inv.id] = take > 0 ? String(Math.round(take * 100) / 100) : "";
      left -= take;
    }
    return next;
  }

  return (
    <Dialog
      open
      size="xl"
      title="Customer receipt"
      onClose={() => onClose(false)}
      onSubmit={async () => {
        const allocations = Object.entries(alloc).map(([id, v]) => ({ invoiceId: id, amount: Number(v) || 0 })).filter((a) => a.amount > 0);
        const saved = await act("save", async () => {
          if (!open) throw new Error("The open invoices are still loading. Try again in a moment.");
          if (tooMuch) throw new Error(`You applied ${money(applied)} to the invoices, but only ${money(amount)} was received${kept ? " with the tax kept back" : ""}. Lower the split or choose "Apply oldest first".`);
          if (amount <= 0) throw new Error("Enter the money received, or the VAT or AIT kept back.");
          return post<{ id: string; no: string }>("/api/finance/receipts", { ...f, amount, vatKept: num(f.vatKept), aitKept: num(f.aitKept), companyId, accountId: f.accountId || usualAccount(lookups, f.method), allocations });
        });
        if (!saved) return;
        await act("save", () => uploadFiles("CUSTOMER_RECEIPT", saved.id, files), `Receipt ${saved.no} recorded`);
        onClose(true);
      }}
      footer={
        <>
          <Button onClick={() => onClose(false)}>Cancel</Button>
          <Button type="submit" variant="primary" loading={pending === "save"}>
            Save receipt
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <FieldGrid className="lg:grid-cols-3">
          <SearchSelectField label="Customer" required value={f.customerId} options={[{ value: "", label: "Choose a customer" }, ...options(lookups?.customers)]} onChange={(e) => { setF({ ...f, customerId: e.target.value, companyId: "" }); setAlloc(null); }} />
          <CompanyField label="Received by (our company)" hint="Its open invoices are shown below" lookups={lookups} value={companyId} onChange={(id) => { setF((x) => ({ ...x, companyId: id })); setAlloc(null); }} />
          <TextField label="Date" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          <TextField label="Money received (BDT)" required {...NUMBER} inputMode="decimal" value={f.amount} onChange={(e) => { setF({ ...f, amount: e.target.value }); setAlloc(null); }} hint="Any amount: part, full or more. More is held as an advance. 0 when only a tax certificate came" />
          <TextField label="VAT kept back by the customer" {...NUMBER} inputMode="decimal" value={f.vatKept} onChange={(e) => { setF({ ...f, vatKept: e.target.value }); setAlloc(null); }} hint="Paid to the government for us (VDS, Mushak 6.6)" />
          <TextField label="AIT kept back by the customer" {...NUMBER} inputMode="decimal" value={f.aitKept} onChange={(e) => { setF({ ...f, aitKept: e.target.value }); setAlloc(null); }} hint="Advance income tax, with a certificate" />
          {num(f.vatKept) > 0 && <TextField label="VAT certificate no." value={f.vatCertNo} onChange={(e) => setF({ ...f, vatCertNo: e.target.value })} hint="Can be entered later" />}
          {num(f.aitKept) > 0 && <TextField label="AIT certificate no." value={f.aitCertNo} onChange={(e) => setF({ ...f, aitCertNo: e.target.value })} hint="Can be entered later" />}
          <MoneyFields direction="in" lookups={lookups} value={f} amount={f.amount} onChange={(v) => setF({ ...f, ...v })} />
          <TextField label="Reference" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} hint="Cheque, transfer or transaction no." />
          <TextAreaField label="Notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={1} />
        </FieldGrid>
        {kept > 0 && <p className="text-[13px] text-ink">Settled altogether <strong>{money(amount)}</strong>: {money(num(f.amount))} money + {money(kept)} tax kept back.</p>}
        <ProofFiles hint="Signed receipt, cheque, deposit slip or tax certificate." onChange={setFiles} />
        {f.customerId && (
          <>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-ink">Apply to invoices</h3>
              <Button size="sm" onClick={() => setAlloc(null)} disabled={!open || amount <= 0}>
                Apply oldest first
              </Button>
            </div>
            {!open ? (
              <p className="text-[13px] text-ink-faint">Loading open invoices…</p>
            ) : !companyId ? (
              <p className="text-[13px] text-ink-faint">Choose which of our companies received the money to see its open invoices.</p>
            ) : open.invoices.length === 0 ? (
              <p className="text-[13px] text-ink-faint">No open invoices. The whole amount is held as an advance.</p>
            ) : (
              <LineTable head={["Invoice", "Date", "Due", "Open", "Apply"]}>
                {open.invoices.map((inv) => (
                  <tr key={inv.id}>
                    <Td className="font-mono text-xs">{inv.no}</Td>
                    <Td>{date(inv.date)}</Td>
                    <Td>{inv.dueDate ? date(inv.dueDate) : "—"}</Td>
                    <Td num>{money(inv.outstanding)}</Td>
                    <Td>
                      <input aria-label={`Apply to ${inv.no}`} inputMode="decimal" className="h-9 w-28 rounded border border-line-strong bg-surface px-2 text-right text-[13px] tabular-nums" value={alloc[inv.id] ?? ""} onChange={(e) => setAlloc({ ...alloc, [inv.id]: plainNumber(e.target.value) })} />
                    </Td>
                  </tr>
                ))}
              </LineTable>
            )}
            {companyId && elsewhere > 0 && <p className="text-[13px] text-warning">{elsewhere} more open invoice{elsewhere === 1 ? " belongs" : "s belong"} to another of our companies. Record a separate receipt for {elsewhere === 1 ? "it" : "them"}.</p>}
            <p role={tooMuch ? "alert" : undefined} className={tooMuch ? "text-[13px] text-danger" : "text-[13px] text-ink-muted"}>
              {tooMuch ? `Applied ${money(applied)}, which is more than the ${money(amount)} received.` : `Applied ${money(applied)} · held as advance ${money(Math.max(0, amount - applied))}`}
            </p>
          </>
        )}
      </div>
    </Dialog>
  );
}

/** Apply a customer advance (unapplied receipt) to an invoice. */
function ApplyDialog({ onClose }: { onClose: (saved: boolean) => void }) {
  const lookups = useLookups();
  const { pending, act } = useAction();
  const [customerId, setCustomerId] = useState("");
  const open = useOpenItems(customerId);
  const [f, setF] = useState({ receiptId: "", invoiceId: "", amount: "", date: todayIso() });
  // An advance pays only the invoices of the company that received it.
  const receivedBy = open?.advances.find((a) => a.id === f.receiptId)?.company.id;
  const invoices = (open?.invoices ?? []).filter((i) => !receivedBy || i.company.id === receivedBy);
  return (
    <Dialog
      open
      size="lg"
      title="Apply customer advance"
      onClose={() => onClose(false)}
      onSubmit={async (e) => {
        e.preventDefault();
        if (await act("save", () => post("/api/finance/receipts/apply", f), "Advance applied")) onClose(true);
      }}
      footer={
        <>
          <Button onClick={() => onClose(false)}>Cancel</Button>
          <Button type="submit" variant="primary" loading={pending === "save"}>
            Apply
          </Button>
        </>
      }
    >
      <FieldGrid>
        <SearchSelectField label="Customer" required value={customerId} options={[{ value: "", label: "Choose a customer" }, ...options(lookups?.customers)]} onChange={(e) => { setCustomerId(e.target.value); setF({ ...f, receiptId: "", invoiceId: "" }); }} className="md:col-span-2" />
        <SelectField label="Advance" required value={f.receiptId} options={[{ value: "", label: open?.advances.length ? "Choose" : "No advances" }, ...(open?.advances ?? []).map((a) => ({ value: a.id, label: `${a.no} · ${a.company.name} · ${money(a.unapplied)}` }))]} onChange={(e) => setF({ ...f, receiptId: e.target.value, invoiceId: "" })} />
        <SelectField label="Invoice" required value={f.invoiceId} options={[{ value: "", label: invoices.length ? "Choose" : "No open invoices" }, ...invoices.map((i) => ({ value: i.id, label: `${i.no} · ${i.company.name} · open ${money(i.outstanding)}` }))]} onChange={(e) => setF({ ...f, invoiceId: e.target.value })} />
        <TextField label="Amount" required {...POSITIVE} inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        <TextField label="Date" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
      </FieldGrid>
    </Dialog>
  );
}
