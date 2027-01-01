"use client";

import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CompanyField, chosenCompany } from "@/components/erp/company-field";
import { Facts, money, Panel, post, put, useAction } from "@/components/erp/kit";
import { options, useLookups } from "@/components/erp/lookups";
import { WithCreate } from "@/components/erp/quick-create";
import { OrderRoute } from "@/components/gifts/order-route";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { SearchSelectField, RequiredNote, TextAreaField, TextField } from "@/components/ui/form-field";
import { FieldGrid, LoadingState } from "@/components/ui/section";
import { useSaveShortcut } from "@/hooks/use-save-shortcut";
import { useSession } from "@/lib/auth/session";
import { toDateInput, todayIso } from "@/lib/validation";
import { formComplete, NUMBER, POSITIVE } from "@/lib/form-check";
import { round4 } from "@/lib/money";

export const COST_FIELDS = [
  ["purchaseCost", "Purchase"],
  ["printingCost", "Printing"],
  ["brandingCost", "Branding"],
  ["packagingCost", "Packaging"],
  ["freightCost", "Freight"],
  ["customsCost", "Customs"],
  ["transportCost", "Transport"],
  ["vatCost", "VAT (non-recoverable)"],
  ["otherCost", "Other"],
] as const;
type CostKey = (typeof COST_FIELDS)[number][0];
/** Costs that a chosen supplier offer can hold already. */
const OFFER_COST_KEYS: CostKey[] = ["printingCost", "brandingCost", "packagingCost", "freightCost", "customsCost", "transportCost"];

export type ItemDraft = {
  id?: string;
  productId: string;
  description: string;
  specifications: string;
  qty: string;
  brandingNotes: string;
  /** VAT as % of the purchase price; "" = the VAT amount is typed. */
  purchaseVatPct: string;
  hasOffers?: boolean;
  /** Costs on top of the supplier's price inside the purchase cost of the chosen offers; VAT % is not on them. */
  importCost?: number;
} & Record<CostKey, string>;

export interface InquiryDraft {
  customerId: string;
  /** "Ordered By": one of our companies. */
  companyId: string;
  company?: { id: string; code: string; name: string };
  date: string;
  contactPerson: string;
  ownerId: string;
  dueDate: string;
  requiredBy: string;
  followUpDate: string;
  occasion: string;
  budget: string;
  notes: string;
  items: ItemDraft[];
}

const blankItem = (): ItemDraft => ({ productId: "", description: "", specifications: "", qty: "1", brandingNotes: "", purchaseVatPct: "", ...(Object.fromEntries(COST_FIELDS.map(([k]) => [k, "0"])) as Record<CostKey, string>) });

export const unitCost = (item: Record<CostKey, string | number>) => COST_FIELDS.reduce((t, [k]) => t + (Number(item[k]) || 0), 0);

/** VAT given as a percentage follows the purchase price. */
const withVat = (item: ItemDraft): ItemDraft => (item.purchaseVatPct === "" ? item : { ...item, vatCost: String(round4((((Number(item.purchaseCost) || 0) - (item.importCost ?? 0)) * (Number(item.purchaseVatPct) || 0)) / 100)) });

const chosenOffers = (item: Record<string, unknown>) => ((item.offers ?? []) as { isSelected: boolean; importCost: number; allocatedQty: number | null }[]).filter((o) => o.isSelected);

/** Loaded inquiry → editable draft. */
export function draftOf(inq: Record<string, unknown> & { items: Record<string, unknown>[] }): InquiryDraft {
  const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  return {
    customerId: s(inq.customerId),
    companyId: s(inq.companyId),
    company: inq.company as InquiryDraft["company"],
    date: toDateInput(inq.date as string),
    contactPerson: s(inq.contactPerson),
    ownerId: s(inq.ownerId),
    dueDate: toDateInput(inq.dueDate as string),
    requiredBy: toDateInput(inq.requiredBy as string),
    followUpDate: toDateInput(inq.followUpDate as string),
    occasion: s(inq.occasion),
    budget: s(inq.budget),
    notes: s(inq.notes),
    items: inq.items.map((i) => ({
      id: i.id as string,
      productId: s(i.productId),
      description: s(i.description),
      specifications: s(i.specifications),
      qty: s(i.qty),
      brandingNotes: s(i.brandingNotes),
      purchaseVatPct: s(i.purchaseVatPct),
      hasOffers: chosenOffers(i).length > 0,
      importCost: chosenOffers(i).reduce((t, o) => t + o.importCost * (o.allocatedQty ?? 0), 0) / (Number(i.qty) || 1),
      ...(Object.fromEntries(COST_FIELDS.map(([k]) => [k, s(i[k])])) as Record<CostKey, string>),
    })),
  };
}

/** New inquiry or edit of an open one: header, requested items and the per-unit cost sheet. */
export function InquiryForm({ id, initial, title, onDone }: { id?: string; initial?: InquiryDraft; title: string; onDone?: (saved: boolean) => void }) {
  const lookups = useLookups();
  const router = useRouter();
  const { user } = useSession();
  const { pending, act } = useAction();
  const [form, setForm] = useState<InquiryDraft>(initial ?? { customerId: "", companyId: "", date: todayIso(), contactPerson: "", ownerId: user?.id ?? "", dueDate: "", requiredBy: "", followUpDate: "", occasion: "", budget: "", notes: "", items: [blankItem()] });
  const set = (patch: Partial<InquiryDraft>) => setForm((f) => ({ ...f, ...patch }));
  const setItem = (index: number, patch: Partial<ItemDraft>) => setForm((f) => ({ ...f, items: f.items.map((it, i) => (i === index ? withVat({ ...it, ...patch }) : it)) }));

  async function save() {
    if (!formComplete("inquiry-form")) return;
    const { company: _c, ...header } = form;
    const body = { ...header, companyId: chosenCompany(lookups, form.companyId), budget: form.budget || null, items: form.items.map(({ hasOffers: _h, importCost: _i, ...i }) => i) };
    const saved = await act("save", () => (id ? put<{ id: string }>(`/api/gifts/inquiries/${id}`, body) : post<{ id: string }>("/api/gifts/inquiries", body)), id ? "Inquiry saved" : "Inquiry created");
    if (saved) {
      if (onDone) onDone(true);
      else router.push(`/gifts/inquiries/${saved.id}`);
    }
  }
  useSaveShortcut(() => void save());

  if (!lookups) return <LoadingState />;
  const total = form.items.reduce((t, i) => t + (Number(i.qty) || 0) * unitCost(i), 0);

  return (
    <PageContainer>
      <PageHead
        title={title}
        actions={
          <>
            <Button onClick={() => (onDone ? onDone(false) : router.back())}>Cancel</Button>
            <Button variant="primary" loading={pending === "save"} onClick={() => void save()}>
              Save
            </Button>
          </>
        }
      />
      {!id && <OrderRoute current="rfq" />}
      <form id="inquiry-form"
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <RequiredNote />
        <Panel title="Inquiry">
          <FieldGrid className="lg:grid-cols-3">
            <SearchSelectField
              label="Customer"
              required
              value={form.customerId}
              options={[{ value: "", label: "Choose a customer" }, ...options(lookups.customers)]}
              onChange={(e) => {
                const c = lookups.customers.find((x) => x.id === e.target.value);
                set({ customerId: e.target.value, contactPerson: form.contactPerson || c?.contactPerson || "" });
              }}
            />
            <CompanyField lookups={lookups} value={form.companyId} current={form.company} onChange={(companyId) => set({ companyId })} />
            <TextField label="Contact person" value={form.contactPerson} onChange={(e) => set({ contactPerson: e.target.value })} />
            <WithCreate kind="employee" onCreated={(ownerId) => set({ ownerId })}>
              <SearchSelectField label="Assign employee" required hint="Type a name. The inquiry moves to this person, who is notified" value={form.ownerId} options={[{ value: "", label: "Choose an employee" }, ...options(lookups.users)]} onChange={(e) => set({ ownerId: e.target.value })} />
            </WithCreate>
            <TextField label="Inquiry date" type="date" required value={form.date} onChange={(e) => set({ date: e.target.value })} />
            <TextField label="Quotation Submission" type="date" value={form.dueDate} onChange={(e) => set({ dueDate: e.target.value })} />
            <TextField label="Required delivery" type="date" value={form.requiredBy} onChange={(e) => set({ requiredBy: e.target.value })} />
            <TextField label="Next follow-up" type="date" value={form.followUpDate} onChange={(e) => set({ followUpDate: e.target.value })} hint="Shown under Reminders" />
            <TextField label="Occasion / campaign" value={form.occasion} onChange={(e) => set({ occasion: e.target.value })} placeholder="e.g. Annual conference 2027" />
            <TextField label="Customer budget (BDT)" inputMode="decimal" value={form.budget} onChange={(e) => set({ budget: e.target.value })} />
            <TextAreaField label="Notes" value={form.notes} onChange={(e) => set({ notes: e.target.value })} rows={1} />
          </FieldGrid>
        </Panel>

        {form.items.map((item, index) => (
          <Panel
            key={item.id ?? `new-${index}`}
            title={`Item ${index + 1}`}
            actions={
              form.items.length > 1 && (
                <Button variant="ghost" size="sm" aria-label={`Remove item ${index + 1}`} onClick={() => set({ items: form.items.filter((_, i) => i !== index) })}>
                  <Trash2 aria-hidden="true" className="size-3.5" />
                  Remove
                </Button>
              )
            }
          >
            <div className="flex flex-col gap-4">
              <FieldGrid className="lg:grid-cols-3">
                <SearchSelectField
                  label="Material Name"
                  hint="From the catalogue. Leave empty for a new gift (created when the order is confirmed)"
                  value={item.productId}
                  options={[{ value: "", label: "New / not in catalogue" }, ...options(lookups.products)]}
                  onChange={(e) => {
                    const p = lookups.products.find((x) => x.id === e.target.value);
                    setItem(index, { productId: e.target.value, description: item.description || p?.name || "" });
                  }}
                />
                <TextField label="Description" required value={item.description} onChange={(e) => setItem(index, { description: e.target.value })} />
                <TextField label="Quantity" required {...POSITIVE} inputMode="decimal" value={item.qty} onChange={(e) => setItem(index, { qty: e.target.value })} />
                <TextAreaField label="Specifications" hint="Material, size, colour, packing" value={item.specifications} onChange={(e) => setItem(index, { specifications: e.target.value })} rows={2} />
                <TextAreaField label="Branding" hint="Logo, print method, positions" value={item.brandingNotes} onChange={(e) => setItem(index, { brandingNotes: e.target.value })} rows={2} />
              </FieldGrid>
              <div>
                <h3 className="mb-2 text-xs font-medium text-ink-muted">Cost sheet, per unit (BDT)</h3>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                  <TextField label="VAT % on purchase price" {...NUMBER} inputMode="decimal" value={item.purchaseVatPct} hint="Empty = type the VAT amount yourself" onChange={(e) => setItem(index, { purchaseVatPct: e.target.value })} />
                  {COST_FIELDS.map(([key, label]) => (
                    <TextField
                      key={key}
                      label={label}
                      inputMode="decimal"
                      value={item[key]}
                      disabled={(key === "purchaseCost" && item.hasOffers) || (key === "vatCost" && item.purchaseVatPct !== "")}
                      hint={key === "purchaseCost" && item.hasOffers ? "From selected offers" : key === "vatCost" && item.purchaseVatPct !== "" ? "Follows the purchase price" : OFFER_COST_KEYS.includes(key) && (item.importCost ?? 0) > 0 ? "Only what is not in the costs of the offer" : key === "transportCost" ? "Imported goods: port to our warehouse" : undefined}
                      onChange={(e) => setItem(index, { [key]: e.target.value } as Partial<ItemDraft>)}
                    />
                  ))}
                </div>
                <Facts className="mt-3" items={[["Unit cost", money(unitCost(item))], ["Line cost", money(unitCost(item) * (Number(item.qty) || 0))]]} />
              </div>
            </div>
          </Panel>
        ))}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button onClick={() => set({ items: [...form.items, blankItem()] })}>
            <Plus aria-hidden="true" className="size-3.5" />
            Add item
          </Button>
          <p className="text-sm text-ink-muted">
            Estimated cost <span className="font-semibold text-ink tabular-nums">{money(total)}</span>
          </p>
        </div>
      </form>
    </PageContainer>
  );
}
