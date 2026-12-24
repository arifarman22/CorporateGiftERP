"use client";

import { useState } from "react";
import { post, useAction } from "@/components/erp/kit";
import { options, PAYMENT_METHODS, useLookups } from "@/components/erp/lookups";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { SearchSelectField, SelectField, TextAreaField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { todayIso } from "@/lib/validation";
import { POSITIVE } from "@/lib/form-check";

/** Pay a supplier (Dr Accounts payable, Cr cash/bank), optionally against a PO. */
export function SupplierPaymentDialog({ supplierId = "", poId, amount = "", onClose }: { supplierId?: string; poId?: string; amount?: string; onClose: (saved: boolean) => void }) {
  const lookups = useLookups();
  const { pending, act } = useAction();
  const [f, setF] = useState({ supplierId, date: todayIso(), amount, method: "BANK", reference: "", notes: "" });
  return (
    <Dialog
      open
      size="lg"
      title="Pay supplier"
      onClose={() => onClose(false)}
      onSubmit={async (e) => {
        e.preventDefault();
        if (await act("save", () => post("/api/purchase/payments", { ...f, poId: poId ?? null }), "Payment recorded")) onClose(true);
      }}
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
        <TextField label="Amount (BDT)" required {...POSITIVE} inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        <SelectField label="Paid by" required value={f.method} options={PAYMENT_METHODS} onChange={(e) => setF({ ...f, method: e.target.value })} />
        <TextField label="Reference" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} hint="Cheque, transfer or transaction no." />
        <TextAreaField label="Notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={1} />
      </FieldGrid>
    </Dialog>
  );
}
