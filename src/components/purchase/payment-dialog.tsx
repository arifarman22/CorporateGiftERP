"use client";

import { useState } from "react";
import { CompanyChoice } from "@/components/erp/company-field";
import { post, useAction } from "@/components/erp/kit";
import { options, useLookups, usualAccount } from "@/components/erp/lookups";
import { MoneyFields } from "@/components/erp/money-fields";
import { ProofFiles, uploadFiles } from "@/components/erp/proof-files";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { SearchSelectField, TextAreaField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { ApiClientError } from "@/lib/api/client";
import { POSITIVE } from "@/lib/form-check";
import { todayIso } from "@/lib/validation";

/** The server asks before more is paid than is owed; the answer is sent as `confirmExtra`. */
export function useExtraPayment() {
  const [message, setMessage] = useState<string | null>(null);
  /** Runs the request; an extra payment opens the question instead of an error. */
  async function guard<T>(request: () => Promise<T>): Promise<T | undefined> {
    try {
      return await request();
    } catch (error) {
      if (!(error instanceof ApiClientError) || !error.details.extraPayment) throw error;
      setMessage(error.message);
      return undefined;
    }
  }
  return { message, guard, close: () => setMessage(null) };
}

export function ExtraPaymentDialog({ message, busy, onConfirm, onClose }: { message: string | null; busy: boolean; onConfirm: () => void; onClose: () => void }) {
  return <ConfirmDialog open={!!message} title="You already paid — this is an extra payment" message={`${message ?? ""} Do you still want to pay it?`} confirmLabel="Yes, pay extra" busy={busy} onConfirm={onConfirm} onClose={onClose} />;
}

/** Pay a supplier (Dr Accounts payable, Cr the chosen account), optionally against a PO. */
export function SupplierPaymentDialog({ supplierId = "", poId, amount = "", onClose }: { supplierId?: string; poId?: string; amount?: string; onClose: (saved: boolean) => void }) {
  const lookups = useLookups();
  const { pending, act } = useAction();
  const extra = useExtraPayment();
  const [f, setF] = useState({ supplierId, date: todayIso(), amount, method: "BANK", accountId: "", companyId: "", reference: "", notes: "" });
  const [files, setFiles] = useState<File[]>([]);

  async function save(confirmExtra = false) {
    const body = { ...f, accountId: f.accountId || usualAccount(lookups, f.method), poId: poId ?? null, confirmExtra };
    const saved = await act("save", () => extra.guard(() => post<{ id: string; no: string }>("/api/purchase/payments", body)));
    if (!saved) return;
    extra.close();
    await act("save", () => uploadFiles("SUPPLIER_PAYMENT", saved.id, files), `Payment ${saved.no} recorded`);
    onClose(true);
  }

  return (
    <>
      <Dialog
        open
        size="lg"
        title="Pay supplier"
        onClose={() => onClose(false)}
        onSubmit={() => void save()}
        footer={
          <>
            <Button onClick={() => onClose(false)}>Cancel</Button>
            <Button type="submit" variant="primary" loading={pending === "save"}>
              Record payment
            </Button>
          </>
        }
      >
        <FieldGrid>
          <SearchSelectField label="Supplier" required value={f.supplierId} disabled={!!supplierId} options={[{ value: "", label: "Choose a supplier" }, ...options(lookups?.suppliers)]} onChange={(e) => setF({ ...f, supplierId: e.target.value })} />
          <TextField label="Date" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          {!poId && <CompanyChoice lookups={lookups} label="Paid for (our company)" value={f.companyId} onChange={(companyId) => setF({ ...f, companyId })} />}
          <MoneyFields direction="out" lookups={lookups} value={f} amount={f.amount} onChange={(v) => setF({ ...f, ...v })} />
          <TextField label="Amount (BDT)" required {...POSITIVE} inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} hint="Part payments are fine" />
          <TextField label="Reference" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} hint="Cheque, transfer or transaction no." />
          <TextAreaField label="Notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={1} />
          <ProofFiles hint="Signed voucher, cheque or bill." onChange={setFiles} />
        </FieldGrid>
      </Dialog>
      <ExtraPaymentDialog message={extra.message} busy={pending === "save"} onConfirm={() => void save(true)} onClose={extra.close} />
    </>
  );
}
