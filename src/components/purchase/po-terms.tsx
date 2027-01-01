"use client";

import { useState } from "react";
import { money, post, useAction } from "@/components/erp/kit";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { TextAreaField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { NUMBER } from "@/lib/form-check";
import { poTotals } from "@/lib/po-total";

export const NO_TERMS = { prNo: "", prDate: "", deliveryPlace: "", partialDelivery: "", paymentTerms: "", tolerance: "", taxTerms: "", otherCondition: "", cc: "", vatPct: "0", discount: "0", transportCharge: "0" };
export type PoTerms = typeof NO_TERMS;
/** As the server takes them. */
export const termsBody = (t: PoTerms) => ({ ...t, prDate: t.prDate || null, vatPct: t.vatPct || 0, discount: t.discount || 0, transportCharge: t.transportCharge || 0 });

/** VAT, discount and transport of a purchase order. */
export function PoAmountFields({ value, onChange, locked }: { value: PoTerms; onChange: (v: PoTerms) => void; locked?: boolean }) {
  const field = (key: "vatPct" | "discount" | "transportCharge", label: string, hint?: string) => <TextField label={label} hint={hint} {...NUMBER} inputMode="decimal" disabled={locked} value={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })} />;
  return (
    <FieldGrid className="lg:grid-cols-3">
      {field("vatPct", "VAT %", "Of the supplier, on the unit prices")}
      {field("discount", "Less: discount (BDT)")}
      {field("transportCharge", "Transport charge (BDT)")}
    </FieldGrid>
  );
}

/** The conditions printed on the purchase order. */
export function PoTermFields({ value, onChange, placeholders = {} }: { value: PoTerms; onChange: (v: PoTerms) => void; placeholders?: Partial<Record<keyof PoTerms, string>> }) {
  const field = (key: keyof PoTerms, label: string, more: { type?: string; hint?: string } = {}) => <TextField label={label} placeholder={placeholders[key]} {...more} value={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })} />;
  return (
    <FieldGrid className="lg:grid-cols-3">
      {field("prNo", "PR no.", { hint: "Purchase requisition" })}
      {field("prDate", "PR date", { type: "date" })}
      {field("paymentTerms", "Terms of payment", { hint: "Empty: those of the supplier" })}
      <TextAreaField label="Place of delivery" hint="Empty: the address of our company" placeholder={placeholders.deliveryPlace} rows={2} className="lg:col-span-3" value={value.deliveryPlace} onChange={(e) => onChange({ ...value, deliveryPlace: e.target.value })} />
      {field("partialDelivery", "Partial delivery")}
      {field("tolerance", "Tolerance")}
      {field("taxTerms", "TDS & VDS")}
      {field("otherCondition", "Other condition")}
      {field("cc", "CC")}
    </FieldGrid>
  );
}

interface EditablePo {
  id: string;
  no: string;
  notes: string | null;
  expectedDate: string | null;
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
  supplier: { paymentTerms: string | null };
  company: { address: string | null };
  giftOrder: { no: string } | null;
  items: { id: string; description: string; spec: string | null; packSize: string | null; qty: number; unitCost: number; receivedQty: number }[];
  receipts: unknown[];
}

/** Everything on the paper that is not a quantity or a price. */
export function PoDetailsDialog({ po, onClose }: { po: EditablePo; onClose: (saved: boolean) => void }) {
  const { pending, act } = useAction();
  const [terms, setTerms] = useState<PoTerms>(() => ({ prNo: po.prNo ?? "", prDate: po.prDate?.slice(0, 10) ?? "", deliveryPlace: po.deliveryPlace ?? "", partialDelivery: po.partialDelivery ?? "", paymentTerms: po.paymentTerms ?? "", tolerance: po.tolerance ?? "", taxTerms: po.taxTerms ?? "", otherCondition: po.otherCondition ?? "", cc: po.cc ?? "", vatPct: String(po.vatPct), discount: String(po.discount), transportCharge: String(po.transportCharge) }));
  const [f, setF] = useState({ expectedDate: po.expectedDate?.slice(0, 10) ?? "", notes: po.notes ?? "" });
  const [items, setItems] = useState(() => po.items.map((i) => ({ id: i.id, spec: i.spec ?? "", packSize: i.packSize ?? "" })));
  const locked = po.receipts.length > 0;
  const before = poTotals(po).grand;
  const after = poTotals({ ...terms, items: po.items }).grand;
  const setItem = (id: string, p: Partial<(typeof items)[number]>) => setItems((rows) => rows.map((r) => (r.id === id ? { ...r, ...p } : r)));
  return (
    <Dialog
      open
      size="2xl"
      title={`Details of ${po.no}`}
      description="What is printed on the purchase order."
      onClose={() => onClose(false)}
      onSubmit={async (e) => {
        e.preventDefault();
        if (await act("save", () => post(`/api/purchase/orders/${po.id}/details`, { ...termsBody(terms), ...f, expectedDate: f.expectedDate || null, items }), "Purchase order saved")) onClose(true);
      }}
      footer={
        <>
          <Button onClick={() => onClose(false)}>Cancel</Button>
          <Button type="submit" variant="primary" loading={pending === "save"}>
            Save · {money(after)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <PoAmountFields value={terms} onChange={setTerms} locked={locked} />
        {locked ? <p className="text-xs text-ink-faint">Goods were already received, so the amounts cannot change any more.</p> : after !== before && <p className="text-xs text-warning">The total changes from {money(before)} to {money(after)}. If approval stages apply, the purchase order has to be approved again.</p>}
        <PoTermFields value={terms} onChange={setTerms} placeholders={{ prNo: po.giftOrder?.no, paymentTerms: po.supplier.paymentTerms ?? undefined, deliveryPlace: po.company.address ?? undefined }} />
        <FieldGrid className="lg:grid-cols-3">
          <TextField label="Delivery date" type="date" value={f.expectedDate} onChange={(e) => setF({ ...f, expectedDate: e.target.value })} />
          <TextAreaField label="Note" rows={1} className="lg:col-span-2" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </FieldGrid>
        {po.items.map((i, n) => (
          <FieldGrid key={i.id} className="lg:grid-cols-3">
            <p className="self-center text-[13px] font-medium">{i.description}</p>
            <TextField label="Spec" value={items[n].spec} onChange={(e) => setItem(i.id, { spec: e.target.value })} />
            <TextField label="Pack size" value={items[n].packSize} onChange={(e) => setItem(i.id, { packSize: e.target.value })} />
          </FieldGrid>
        ))}
      </div>
    </Dialog>
  );
}
