"use client";

import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { Activities, Attachments } from "@/components/erp/record-extras";
import { Loaded, Panel, post, put, useAction, useApi } from "@/components/erp/kit";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { CheckboxField, RequiredNote, SelectField, TextAreaField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { useSaveShortcut } from "@/hooks/use-save-shortcut";
import { useSession } from "@/lib/auth/session";
import { formComplete } from "@/lib/form-check";
import { SUPPLIER_TYPES, supplierNoFits, type SupplierType } from "@/lib/supplier-type";

interface Supplier {
  id?: string;
  code?: string;
  type: SupplierType;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  country: string;
  paymentTerms: string;
  notes: string;
  isActive: boolean;
}

const blank: Supplier = { type: "LOCAL", name: "", contactPerson: "", phone: "", email: "", address: "", country: "Bangladesh", paymentTerms: "", notes: "", isActive: true };

export default function SupplierPage() {
  const { id } = useParams<{ id: string }>();
  const state = useApi<Supplier>(id === "new" ? null : `/api/masters/suppliers/${id}`, { live: false });
  if (id === "new") return <SupplierForm initial={blank} />;
  return <Loaded state={state}>{(s) => <SupplierForm key={s.id} initial={Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v ?? ""])) as unknown as Supplier} />}</Loaded>;
}

function SupplierForm({ initial }: { initial: Supplier }) {
  const router = useRouter();
  const { can } = useSession();
  const { pending, act } = useAction();
  const [f, setF] = useState(initial);
  const [code, setCode] = useState(initial.code);
  const [newNumber, setNewNumber] = useState(false);
  const series = SUPPLIER_TYPES.find((t) => t.value === f.type)!;
  /** The number is not from the series of the type: an old one, or the type was changed. */
  const otherSeries = !!code && !supplierNoFits({ code, type: f.type });
  const set = (p: Partial<Supplier>) => setF((x) => ({ ...x, ...p }));
  const editable = can(initial.id ? "masters:edit" : "masters:create");

  async function save() {
    if (!formComplete("supplier-form")) return;
    const body = { type: f.type, ...(otherSeries ? { newNumber } : {}), name: f.name, contactPerson: f.contactPerson, phone: f.phone, email: f.email, address: f.address, country: f.country, paymentTerms: f.paymentTerms, notes: f.notes, isActive: f.isActive };
    const saved = await act("save", () => (initial.id ? put<{ id: string; code: string }>(`/api/masters/suppliers/${initial.id}`, body) : post<{ id: string; code: string }>("/api/masters/suppliers", body)), "Supplier saved");
    if (!saved) return;
    setCode(saved.code);
    setNewNumber(false);
    if (!initial.id) router.replace(`/masters/suppliers/${saved.id}`);
  }
  useSaveShortcut(() => void save(), editable);

  return (
    <PageContainer>
      <PageHead
        title={initial.id ? f.name || "Supplier" : "New supplier"}
        subtitle={code}
        actions={
          editable && (
            <Button variant="primary" loading={pending === "save"} onClick={() => void save()}>
              Save
            </Button>
          )
        }
      />
      <form id="supplier-form" className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <RequiredNote />
        <fieldset disabled={!editable}>
          <Panel title="Supplier">
            <FieldGrid className="lg:grid-cols-3">
              <TextField label="Name" required value={f.name} onChange={(e) => set({ name: e.target.value })} />
              <SelectField label="Type" required value={f.type} options={SUPPLIER_TYPES.map((t) => ({ value: t.value, label: `${t.label} (${t.series} …)` }))} onChange={(e) => set({ type: e.target.value as SupplierType })} hint={f.type === "IMPORTED" ? "Offers also ask for freight, duty, tax and the other import costs" : "Gives the supplier number"} />
              {otherSeries && <CheckboxField label={`Give a new number from the ${series.label.toLowerCase()} series (${series.series} …)`} hint={`Now ${code}. Papers already printed keep the old number`} checked={newNumber} onChange={(e) => setNewNumber(e.target.checked)} />}
              <TextField label="Contact person" value={f.contactPerson} onChange={(e) => set({ contactPerson: e.target.value })} />
              <TextField label="Phone" type="tel" value={f.phone} onChange={(e) => set({ phone: e.target.value })} />
              <TextField label="Email" type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} />
              <TextField label="Country" value={f.country} onChange={(e) => set({ country: e.target.value })} />
              <TextField label="Payment terms" value={f.paymentTerms} onChange={(e) => set({ paymentTerms: e.target.value })} placeholder="e.g. 30 days after delivery" />
              <TextAreaField label="Address" value={f.address} onChange={(e) => set({ address: e.target.value })} rows={2} />
              <TextAreaField label="Notes" value={f.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} />
              <CheckboxField label="Active" checked={f.isActive} onChange={(e) => set({ isActive: e.target.checked })} />
            </FieldGrid>
          </Panel>
        </fieldset>
      </form>
      {initial.id && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Activities entityType="SUPPLIER" entityId={initial.id} />
          <Attachments entityType="SUPPLIER" entityId={initial.id} />
        </div>
      )}
    </PageContainer>
  );
}
