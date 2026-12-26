"use client";

import { Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { Activities, Attachments } from "@/components/erp/record-extras";
import { Loaded, Panel, post, put, useAction, useApi } from "@/components/erp/kit";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button, buttonClasses } from "@/components/ui/button";
import { Checkbox, CheckboxField, RequiredNote, TextAreaField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { useSaveShortcut } from "@/hooks/use-save-shortcut";
import { useSession } from "@/lib/auth/session";
import { formComplete } from "@/lib/form-check";

interface Contact {
  name: string;
  designation: string;
  phone: string;
  email: string;
  isPrimary: boolean;
}
interface Customer {
  id?: string;
  code?: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  billingAddress: string;
  deliveryAddress: string;
  binNo: string;
  tinNo: string;
  paymentTerms: string;
  creditDays: number | string;
  notes: string;
  isActive: boolean;
  contacts: Contact[];
}

const blank: Customer = { name: "", contactPerson: "", phone: "", email: "", billingAddress: "", deliveryAddress: "", binNo: "", tinNo: "", paymentTerms: "", creditDays: 0, notes: "", isActive: true, contacts: [] };
const clean = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v ?? ""])) as T;

export default function CustomerPage() {
  const { id } = useParams<{ id: string }>();
  const state = useApi<Customer>(id === "new" ? null : `/api/masters/customers/${id}`, { live: false });
  if (id === "new") return <CustomerForm initial={blank} />;
  return <Loaded state={state}>{(c) => <CustomerForm key={c.id} initial={{ ...clean(c), contacts: c.contacts.map(clean) }} />}</Loaded>;
}

function CustomerForm({ initial }: { initial: Customer }) {
  const router = useRouter();
  const { can } = useSession();
  const { pending, act } = useAction();
  const [f, setF] = useState(initial);
  const set = (p: Partial<Customer>) => setF((x) => ({ ...x, ...p }));
  const setContact = (i: number, p: Partial<Contact>) => set({ contacts: f.contacts.map((c, j) => (j === i ? { ...c, ...p } : p.isPrimary ? { ...c, isPrimary: false } : c)) });
  const editable = can(initial.id ? "masters:edit" : "masters:create");

  async function save() {
    if (!formComplete("customer-form")) return;
    const { id: _i, code: _c, ...body } = f;
    const saved = await act("save", () => (initial.id ? put<{ id: string }>(`/api/masters/customers/${initial.id}`, body) : post<{ id: string }>("/api/masters/customers", body)), "Customer saved");
    if (saved && !initial.id) router.replace(`/masters/customers/${saved.id}`);
  }
  useSaveShortcut(() => void save(), editable);

  return (
    <PageContainer>
      <PageHead
        title={initial.id ? f.name || "Customer" : "New customer"}
        subtitle={initial.code}
        actions={
          <>
            {initial.id && can("gifts:view") && (
              <Link href={`/gifts/reports/customer?customerId=${initial.id}`} className={buttonClasses()}>
                All data of this customer
              </Link>
            )}
            {editable && (
              <Button variant="primary" loading={pending === "save"} onClick={() => void save()}>
                Save
              </Button>
            )}
          </>
        }
      />
      <form id="customer-form" className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <RequiredNote />
        <fieldset disabled={!editable} className="flex flex-col gap-4">
          <Panel title="Customer">
            <FieldGrid className="lg:grid-cols-3">
              <TextField label="Name" required value={f.name} onChange={(e) => set({ name: e.target.value })} />
              <TextField label="Main contact" value={f.contactPerson} onChange={(e) => set({ contactPerson: e.target.value })} />
              <TextField label="Phone" type="tel" value={f.phone} onChange={(e) => set({ phone: e.target.value })} />
              <TextField label="Email" type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} />
              <TextField label="BIN (VAT registration)" value={f.binNo} onChange={(e) => set({ binNo: e.target.value })} />
              <TextField label="TIN" value={f.tinNo} onChange={(e) => set({ tinNo: e.target.value })} />
              <TextAreaField label="Billing address" value={f.billingAddress} onChange={(e) => set({ billingAddress: e.target.value })} rows={2} />
              <TextAreaField label="Delivery address" value={f.deliveryAddress} onChange={(e) => set({ deliveryAddress: e.target.value })} rows={2} />
              <TextAreaField label="Notes" value={f.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} />
              <TextField label="Payment terms" value={f.paymentTerms} onChange={(e) => set({ paymentTerms: e.target.value })} placeholder="e.g. 50% advance, balance on delivery" />
              <TextField label="Credit days" inputMode="numeric" value={String(f.creditDays)} onChange={(e) => set({ creditDays: e.target.value })} />
              <CheckboxField label="Active" checked={f.isActive} onChange={(e) => set({ isActive: e.target.checked })} />
            </FieldGrid>
          </Panel>
          <Panel
            title="Contacts"
            actions={
              <Button size="sm" onClick={() => set({ contacts: [...f.contacts, { name: "", designation: "", phone: "", email: "", isPrimary: f.contacts.length === 0 }] })}>
                <Plus aria-hidden="true" className="size-3.5" />
                Add contact
              </Button>
            }
          >
            {f.contacts.length === 0 ? (
              <p className="text-[13px] text-ink-faint">No contacts. Add the people who order, approve artwork and receive goods.</p>
            ) : (
              <div className="flex flex-col gap-3">
                {f.contacts.map((c, i) => (
                  <div key={i} className="grid items-end gap-3 border-b border-line pb-3 last:border-0 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_auto_auto]">
                    <TextField label="Name" required value={c.name} onChange={(e) => setContact(i, { name: e.target.value })} />
                    <TextField label="Designation" value={c.designation} onChange={(e) => setContact(i, { designation: e.target.value })} />
                    <TextField label="Phone" type="tel" value={c.phone} onChange={(e) => setContact(i, { phone: e.target.value })} />
                    <TextField label="Email" type="email" value={c.email} onChange={(e) => setContact(i, { email: e.target.value })} />
                    <label className="flex h-9 items-center gap-2 text-[13px] text-ink">
                      <Checkbox checked={c.isPrimary} onChange={(e) => setContact(i, { isPrimary: e.target.checked })} />
                      Primary
                    </label>
                    <Button variant="ghost" size="icon" aria-label={`Remove contact ${c.name || i + 1}`} onClick={() => set({ contacts: f.contacts.filter((_, j) => j !== i) })}>
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </fieldset>
      </form>
      {initial.id && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Activities entityType="CUSTOMER" entityId={initial.id} />
          <Attachments entityType="CUSTOMER" entityId={initial.id} />
        </div>
      )}
    </PageContainer>
  );
}
