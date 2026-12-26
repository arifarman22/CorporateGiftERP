"use client";

import { Plus, Star, Upload } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ProductPhoto } from "@/components/erp/product-photo";
import { Activities, Attachments } from "@/components/erp/record-extras";
import { date, LineTable, Loaded, money, Panel, pct, post, put, qty, Status, Td, useAction, useApi } from "@/components/erp/kit";
import { options, useLookups } from "@/components/erp/lookups";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { CheckboxField, RequiredNote, SearchSelectField, TextAreaField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { useSaveShortcut } from "@/hooks/use-save-shortcut";
import { apiRequest } from "@/lib/api/client";
import { useSession } from "@/lib/auth/session";
import { formComplete, NUMBER, POSITIVE } from "@/lib/form-check";

interface SupplierPrice {
  id: string;
  price: number;
  currency: string;
  exchangeRate: number;
  minQty: number | null;
  leadTimeDays: number | null;
  isPreferred: boolean;
  validUntil: string | null;
  notes: string | null;
  createdAt: string;
  supplier: { id: string; name: string; code: string };
}
interface Product {
  id?: string;
  sku: string;
  name: string;
  category: string;
  brand: string;
  unit: string;
  description: string;
  specifications: string;
  brandingOptions: string;
  imageUrl: string;
  standardCost: number | string;
  sellingPrice: number | string;
  isActive: boolean;
  supplierPrices?: SupplierPrice[];
}

const blank: Product = { sku: "", name: "", category: "Corporate Gifts", brand: "", unit: "pcs", description: "", specifications: "", brandingOptions: "", imageUrl: "", standardCost: 0, sellingPrice: 0, isActive: true };

export default function ProductPage() {
  const { id } = useParams<{ id: string }>();
  const state = useApi<Product>(id === "new" ? null : `/api/masters/products/${id}`, { live: false });
  if (id === "new") return <ProductForm initial={blank} reload={() => undefined} />;
  return (
    <Loaded state={state}>
      {(p) => <ProductForm key={p.id} initial={{ ...(Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v ?? ""])) as unknown as Product), supplierPrices: p.supplierPrices }} reload={state.reload} />}
    </Loaded>
  );
}

function ProductForm({ initial, reload }: { initial: Product; reload: () => void }) {
  const router = useRouter();
  const { can } = useSession();
  const { pending, act } = useAction();
  const [f, setF] = useState(initial);
  const [adding, setAdding] = useState(false);
  const set = (p: Partial<Product>) => setF((x) => ({ ...x, ...p }));
  const editable = can(initial.id ? "masters:edit" : "masters:create");

  async function save() {
    if (!formComplete("product-form")) return;
    const { id: _i, supplierPrices: _s, ...rest } = f;
    const saved = await act("save", () => (initial.id ? put<{ id: string }>(`/api/masters/products/${initial.id}`, rest) : post<{ id: string }>("/api/masters/products", rest)), "Product saved");
    if (saved && !initial.id) router.replace(`/masters/products/${saved.id}`);
  }
  useSaveShortcut(() => void save(), editable);

  /** The photo is kept as a file of the product; the catalogue shows the one linked here. */
  const photoInput = useRef<HTMLInputElement>(null);
  async function uploadPhoto(file: File) {
    if (!formComplete("product-form")) return;
    const form = new FormData();
    form.set("file", file);
    const { id: _i, supplierPrices: _s, ...rest } = f;
    await act(
      "photo",
      async () => {
        const saved = await apiRequest<{ id: string }>(`/api/common/attachments?entityType=PRODUCT&entityId=${initial.id}`, { method: "POST", body: form });
        const imageUrl = `/api/common/attachments/${saved.id}`;
        await put(`/api/masters/products/${initial.id}`, { ...rest, imageUrl });
        set({ imageUrl });
      },
      "Photo saved",
    );
    if (photoInput.current) photoInput.current.value = "";
  }

  return (
    <PageContainer>
      <PageHead
        title={initial.id ? f.name || "Product" : "New product"}
        subtitle={initial.id ? initial.sku : undefined}
        actions={
          editable && (
            <Button variant="primary" loading={pending === "save"} onClick={() => void save()}>
              Save
            </Button>
          )
        }
      />
      <div className="flex flex-col gap-4">
        <form id="product-form" className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <RequiredNote />
          <fieldset disabled={!editable}>
            <Panel title="Product">
              <div className="mb-4 flex items-center gap-4">
                <ProductPhoto src={f.imageUrl} name={f.name} className="size-28" />
                {initial.id && editable ? (
                  <div>
                    <input ref={photoInput} type="file" className="sr-only" aria-label="Choose a product photo" accept="image/png,image/jpeg,image/webp" onChange={(e) => e.target.files?.[0] && void uploadPhoto(e.target.files[0])} />
                    <Button loading={pending === "photo"} onClick={() => photoInput.current?.click()}>
                      <Upload aria-hidden="true" className="size-3.5" />
                      Upload photo
                    </Button>
                    <p className="mt-1 text-xs text-ink-faint">PNG, JPG or WebP, up to 8 MB. Also saves the changes on this form.</p>
                  </div>
                ) : (
                  !initial.id && <p className="text-xs text-ink-faint">Save the product first to upload a photo, or paste an image link below.</p>
                )}
              </div>
              <FieldGrid className="lg:grid-cols-3">
                <TextField label="Material Name" required value={f.name} onChange={(e) => set({ name: e.target.value })} />
                <TextField label="SKU" value={f.sku} onChange={(e) => set({ sku: e.target.value })} hint={initial.id ? undefined : "Empty = next GFT number"} />
                <TextField label="Unit" required value={f.unit} onChange={(e) => set({ unit: e.target.value })} />
                <TextField label="Category" value={f.category} onChange={(e) => set({ category: e.target.value })} />
                <TextField label="Brand" value={f.brand} onChange={(e) => set({ brand: e.target.value })} />
                <TextField label="Image link" value={f.imageUrl} onChange={(e) => set({ imageUrl: e.target.value })} />
                <TextField label="Standard cost (BDT)" inputMode="decimal" value={String(f.standardCost)} onChange={(e) => set({ standardCost: e.target.value })} />
                <TextField label="List price (BDT)" inputMode="decimal" value={String(f.sellingPrice)} onChange={(e) => set({ sellingPrice: e.target.value })} />
                <CheckboxField label="Active" checked={f.isActive} onChange={(e) => set({ isActive: e.target.checked })} />
                <TextAreaField label="Description" value={f.description} onChange={(e) => set({ description: e.target.value })} rows={3} />
                <TextAreaField label="Specifications" value={f.specifications} onChange={(e) => set({ specifications: e.target.value })} rows={3} hint="Material, size, colour, packing" />
                <TextAreaField label="Branding options" value={f.brandingOptions} onChange={(e) => set({ brandingOptions: e.target.value })} rows={3} hint="Print methods, positions, max colours" />
              </FieldGrid>
            </Panel>
          </fieldset>
        </form>

        {initial.id && (
          <>
            <Panel
              title="Supplier prices"
              flush
              actions={
                can("purchase:create") && (
                  <Button size="sm" onClick={() => setAdding(true)}>
                    <Plus aria-hidden="true" className="size-3.5" />
                    Add price
                  </Button>
                )
              }
            >
              {(initial.supplierPrices ?? []).length === 0 ? (
                <p className="p-4 text-[13px] text-ink-faint">No supplier prices. They are also added when offers are selected on inquiries.</p>
              ) : (
                <LineTable head={["Supplier", "Price", "BDT", "From qty", "Lead time", "Valid until", "Added"]}>
                  {initial.supplierPrices!.map((s) => (
                    <tr key={s.id}>
                      <Td>
                        <span className="flex items-center gap-1.5">
                          {s.isPreferred && <Star aria-label="Preferred supplier" className="size-3.5 fill-warning text-warning" />}
                          {s.supplier.name}
                        </span>
                        {s.notes && <span className="text-xs text-ink-faint">{s.notes}</span>}
                      </Td>
                      <Td num>{money(s.price)} {s.currency !== "BDT" && <span className="text-xs text-ink-faint">{s.currency}</span>}</Td>
                      <Td num>{money(s.price * s.exchangeRate)}</Td>
                      <Td num>{s.minQty ? qty(s.minQty) : "—"}</Td>
                      <Td num>{s.leadTimeDays !== null ? `${s.leadTimeDays} d` : "—"}</Td>
                      <Td>{s.validUntil ? date(s.validUntil) : "—"}</Td>
                      <Td className="text-ink-faint">{date(s.createdAt)}</Td>
                    </tr>
                  ))}
                </LineTable>
              )}
            </Panel>
            {can("profit:view") && <PricingHistory productId={initial.id} />}
            <div className="grid gap-4 lg:grid-cols-2">
              <Attachments entityType="PRODUCT" entityId={initial.id} />
              <Activities entityType="PRODUCT" entityId={initial.id} />
            </div>
          </>
        )}
      </div>
      {adding && initial.id && <PriceDialog productId={initial.id} onClose={(saved) => { setAdding(false); if (saved) reload(); }} />}
    </PageContainer>
  );
}

interface History {
  quoted: { qty: number; unitPrice: number; unitCost: number; marginPct: number; quotation: { id: string; no: string; revision: number; date: string; status: string; customer: { name: string } } }[];
  ordered: { qty: number; unitPrice: number; order: { id: string; no: string; date: string; customer: { name: string } } }[];
}

/** What each customer was quoted and sold this product for (blueprint §02 pricing history). */
function PricingHistory({ productId }: { productId: string }) {
  const state = useApi<History>(`/api/masters/products/${productId}/pricing-history`, { live: false });
  return (
    <Panel title="Customer pricing history" flush>
      <Loaded state={state}>
        {(h) =>
          h.quoted.length === 0 && h.ordered.length === 0 ? (
            <p className="p-4 text-[13px] text-ink-faint">Not quoted or sold yet.</p>
          ) : (
            <LineTable head={["Date", "Document", "Customer", "Qty", "Price", "Margin"]}>
              {h.ordered.map((o) => (
                <tr key={`o-${o.order.id}`}>
                  <Td>{date(o.order.date)}</Td>
                  <Td><Link href={`/gifts/orders/${o.order.id}`} className="font-mono text-xs text-accent-strong hover:underline">{o.order.no}</Link> <Status status="CONFIRMED" label="Sold" /></Td>
                  <Td>{o.order.customer.name}</Td>
                  <Td num>{qty(o.qty)}</Td>
                  <Td num>{money(o.unitPrice)}</Td>
                  <Td num>—</Td>
                </tr>
              ))}
              {h.quoted.map((q, i) => (
                <tr key={`q-${q.quotation.id}-${i}`}>
                  <Td>{date(q.quotation.date)}</Td>
                  <Td><Link href={`/gifts/quotations/${q.quotation.id}`} className="font-mono text-xs text-accent-strong hover:underline">{q.quotation.no} r{q.quotation.revision}</Link> <Status status={q.quotation.status} /></Td>
                  <Td>{q.quotation.customer.name}</Td>
                  <Td num>{qty(q.qty)}</Td>
                  <Td num>{money(q.unitPrice)}</Td>
                  <Td num>{pct(q.marginPct)}</Td>
                </tr>
              ))}
            </LineTable>
          )
        }
      </Loaded>
    </Panel>
  );
}

function PriceDialog({ productId, onClose }: { productId: string; onClose: (saved: boolean) => void }) {
  const lookups = useLookups();
  const { pending, act } = useAction();
  const [f, setF] = useState({ supplierId: "", price: "", currency: "BDT", exchangeRate: "1", minQty: "", leadTimeDays: "", isPreferred: false, validUntil: "", notes: "" });
  return (
    <Dialog
      open
      size="lg"
      title="Supplier price"
      onClose={() => onClose(false)}
      onSubmit={async (e) => {
        e.preventDefault();
        const body = { ...f, minQty: f.minQty || null, leadTimeDays: f.leadTimeDays || null, validUntil: f.validUntil || null };
        if (await act("save", () => post(`/api/masters/products/${productId}/prices`, body), "Price added")) onClose(true);
      }}
      footer={
        <>
          <Button onClick={() => onClose(false)}>Cancel</Button>
          <Button type="submit" variant="primary" loading={pending === "save"}>
            Add price
          </Button>
        </>
      }
    >
      <FieldGrid>
        <SearchSelectField label="Supplier" required value={f.supplierId} options={[{ value: "", label: "Choose a supplier" }, ...options(lookups?.suppliers)]} onChange={(e) => setF({ ...f, supplierId: e.target.value })} className="md:col-span-2" />
        <TextField label="Price" required {...NUMBER} inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} />
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Currency" required maxLength={3} value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value.toUpperCase() })} />
          <TextField label="Rate to BDT" required {...POSITIVE} inputMode="decimal" value={f.exchangeRate} onChange={(e) => setF({ ...f, exchangeRate: e.target.value })} />
        </div>
        <TextField label="From quantity" inputMode="decimal" value={f.minQty} onChange={(e) => setF({ ...f, minQty: e.target.value })} />
        <TextField label="Lead time (days)" inputMode="numeric" value={f.leadTimeDays} onChange={(e) => setF({ ...f, leadTimeDays: e.target.value })} />
        <TextField label="Valid until" type="date" value={f.validUntil} onChange={(e) => setF({ ...f, validUntil: e.target.value })} />
        <CheckboxField label="Preferred supplier" checked={f.isPreferred} onChange={(e) => setF({ ...f, isPreferred: e.target.checked })} />
        <TextAreaField label="Notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={2} className="md:col-span-2" />
      </FieldGrid>
    </Dialog>
  );
}
