"use client";

import { useState } from "react";
import { FormDialog, type Close } from "@/components/erp/form-dialog";
import { money, post } from "@/components/erp/kit";
import { useLookups, usualAccount } from "@/components/erp/lookups";
import { MoneyFields } from "@/components/erp/money-fields";
import { TextAreaField, TextField } from "@/components/ui/form-field";
import { POSITIVE } from "@/lib/form-check";
import { todayIso } from "@/lib/validation";

/** Gives the unused part of a receipt back to the customer. */
export function RefundDialog({ receipt, onClose }: { receipt: { id: string; no: string; unapplied: number }; onClose: Close }) {
  const lookups = useLookups();
  const [f, setF] = useState({ date: todayIso(), amount: String(receipt.unapplied), method: "BANK", accountId: "", reference: "", reason: "" });
  return (
    <FormDialog title={`Refund from ${receipt.no}`} description={`${money(receipt.unapplied)} of this receipt is unused and can be given back.`} button="Record refund" onSave={() => post("/api/finance/refunds", { ...f, receiptId: receipt.id, accountId: f.accountId || usualAccount(lookups, f.method) })} onClose={onClose}>
      <TextField label="Amount (BDT)" required {...POSITIVE} inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
      <TextField label="Date" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
      <MoneyFields direction="out" lookups={lookups} value={f} amount={f.amount} onChange={(v) => setF({ ...f, ...v })} />
      <TextField label="Reference" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} hint="Cheque, transfer or transaction no." />
      <TextAreaField label="Why is it given back?" required rows={2} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} className="md:col-span-2" />
    </FormDialog>
  );
}
