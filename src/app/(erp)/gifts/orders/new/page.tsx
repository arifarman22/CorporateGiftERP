"use client";

import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CompanyField, chosenCompany } from "@/components/erp/company-field";
import { LineTable, Loaded, money, Panel, post, Td, useAction, useApi } from "@/components/erp/kit";
import { options, useLookups } from "@/components/erp/lookups";
import { WithCreate } from "@/components/erp/quick-create";
import { OrderRoute } from "@/components/gifts/order-route";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { RequiredNote, SearchSelectField, TextAreaField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { SearchSelect } from "@/components/ui/search-select";
import { useSaveShortcut } from "@/hooks/use-save-shortcut";
import { useSession } from "@/lib/auth/session";
import { formComplete, NUMBER, POSITIVE } from "@/lib/form-check";
import { todayIso } from "@/lib/validation";

type Rates = { defaultVatPct: number; aitPct: number };
const blankLine = { productId: "", description: "", qty: "1", unitCost: "", unitPrice: "" };

/** A customer who orders straight away: the sales order without inquiry and quotation. */
export default function DirectOrderPage() {
  const state = useApi<{ gifts: Rates }>("/api/settings", { live: false });
  return <Loaded state={state}>{(s) => <DirectOrderForm rates={s.gifts} />}</Loaded>;
}

function DirectOrderForm({ rates }: { rates: Rates }) {
  const lookups = useLookups();
  const router = useRouter();
  const { user } = useSession();
  const { pending, act } = useAction();
  const [f, setF] = useState({ customerId: "", companyId: "", ownerId: user?.id ?? "", date: todayIso(), customerPoNo: "", customerPoDate: "", deliveryDate: "", billSubmissionDate: "", creditDays: "", deliveryAddress: "", paymentTerms: "", notes: "", discount: "0", vatPct: String(rates.defaultVatPct), aitPct: String(rates.aitPct) });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const [items, setItems] = useState([blankLine]);
  const setItem = (i: number, p: Partial<typeof blankLine>) => setItems((rows) => rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const net = items.reduce((t, i) => t + (Number(i.qty) || 0) * (Number(i.unitPrice) || 0), 0) - (Number(f.discount) || 0);
  const vat = (net * (Number(f.vatPct) || 0)) / 100;
  const cell = "h-9 w-full rounded border border-line-strong bg-surface px-2 text-[13px]";

  // Everyone else needs a second person for the release; the owner may release their own order.
  const mayRelease = user?.role === "OWNER";

  async function save(release = false) {
    if (!formComplete("direct-order-form")) return;
    const body = { ...f, companyId: chosenCompany(lookups, f.companyId), creditDays: f.creditDays === "" ? null : f.creditDays, discount: f.discount || 0, vatPct: f.vatPct || 0, aitPct: f.aitPct || 0, items };
    const order = await act(release ? "release" : "save", () => post<{ id: string }>("/api/gifts/orders", body), release ? undefined : "Sales order created. It waits for release");
    if (!order) return;
    // If only the release fails, the order is saved and can be released from its own page.
    if (release) await act("release", () => post(`/api/gifts/orders/${order.id}/release`, {}), "Sales order confirmed and released");
    router.push(`/gifts/orders/${order.id}`);
  }
  useSaveShortcut(() => void save());

  return (
    <PageContainer>
      <PageHead
        title="New order without RFQ"
        subtitle="For a customer who has already confirmed the order. A manager releases it before work starts."
        actions={
          <>
            <Button onClick={() => router.back()}>Cancel</Button>
            <Button variant={mayRelease ? undefined : "primary"} loading={pending === "save"} disabled={!!pending} onClick={() => void save()}>
              Save
            </Button>
            {mayRelease && (
              <Button variant="primary" loading={pending === "release"} disabled={!!pending} onClick={() => void save(true)}>
                Save and release
              </Button>
            )}
          </>
        }
      />
      <OrderRoute current="direct" />
      <form id="direct-order-form" className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <RequiredNote />
        <Panel title="Order">
          <FieldGrid className="lg:grid-cols-4">
            <SearchSelectField
              label="Customer"
              required
              value={f.customerId}
              options={[{ value: "", label: "Choose a customer" }, ...options(lookups?.customers)]}
              onChange={(e) => {
                const c = lookups?.customers.find((x) => x.id === e.target.value);
                set({ customerId: e.target.value, creditDays: c ? String(c.creditDays) : "", deliveryAddress: c?.deliveryAddress ?? "" });
              }}
            />
            <CompanyField lookups={lookups} value={f.companyId} onChange={(companyId) => set({ companyId })} />
            <WithCreate kind="employee" onCreated={(ownerId) => set({ ownerId })}>
              <SearchSelectField label="Assign employee" required value={f.ownerId} options={[{ value: "", label: "Choose an employee" }, ...options(lookups?.users)]} onChange={(e) => set({ ownerId: e.target.value })} />
            </WithCreate>
            <TextField label="Order date" type="date" required value={f.date} onChange={(e) => set({ date: e.target.value })} />
            <TextField label="Customer PO / work order no." value={f.customerPoNo} onChange={(e) => set({ customerPoNo: e.target.value })} />
            <TextField label="Customer PO date" type="date" value={f.customerPoDate} onChange={(e) => set({ customerPoDate: e.target.value })} />
            <TextField label="Delivery date" type="date" value={f.deliveryDate} onChange={(e) => set({ deliveryDate: e.target.value })} />
            <TextField label="Bill submission date" type="date" value={f.billSubmissionDate} onChange={(e) => set({ billSubmissionDate: e.target.value })} />
            <TextField label="Credit days" inputMode="numeric" value={f.creditDays} onChange={(e) => set({ creditDays: e.target.value })} />
            <TextField label="Discount (BDT)" {...NUMBER} inputMode="decimal" value={f.discount} onChange={(e) => set({ discount: e.target.value })} />
            <TextField label="VAT %" {...NUMBER} inputMode="decimal" value={f.vatPct} onChange={(e) => set({ vatPct: e.target.value })} />
            <TextField label="AIT %" {...NUMBER} inputMode="decimal" value={f.aitPct} onChange={(e) => set({ aitPct: e.target.value })} hint="Income tax the customer keeps back" />
            <TextField label="Payment terms" value={f.paymentTerms} onChange={(e) => set({ paymentTerms: e.target.value })} hint="Empty = the customer's" />
            <TextAreaField label="Delivery address" value={f.deliveryAddress} onChange={(e) => set({ deliveryAddress: e.target.value })} rows={2} className="lg:col-span-2" />
            <TextAreaField label="Notes" value={f.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} className="lg:col-span-2" />
          </FieldGrid>
        </Panel>
        <Panel title="Items" flush>
          <LineTable
            head={["Material Name", "Description *", "Qty *", "Est. unit cost *", "Unit price *", "Amount", ""]}
            foot={
              <tr>
                <Td colSpan={5} className="text-right">VAT {money(vat)} · Order total</Td>
                <Td num>{money(net + vat)}</Td>
                <Td />
              </tr>
            }
          >
            {items.map((it, i) => (
              <tr key={i}>
                <Td className="min-w-52">
                  <SearchSelect
                    aria-label={`Material of line ${i + 1}`}
                    placeholder={false}
                    value={it.productId}
                    options={[{ value: "", label: "New / not in catalogue" }, ...options(lookups?.products)]}
                    onChange={(e) => {
                      const p = lookups?.products.find((x) => x.id === e.target.value);
                      setItem(i, { productId: e.target.value, ...(p ? { description: p.name, unitCost: p.standardCost ? String(p.standardCost) : it.unitCost, unitPrice: p.sellingPrice ? String(p.sellingPrice) : it.unitPrice } : {}) });
                    }}
                  />
                </Td>
                <Td className="min-w-48"><input aria-label={`Description of line ${i + 1}`} required className={cell} value={it.description} onChange={(e) => setItem(i, { description: e.target.value })} /></Td>
                <Td className="w-24"><input aria-label={`Quantity of line ${i + 1}`} required {...POSITIVE} inputMode="decimal" className={`${cell} text-right`} value={it.qty} onChange={(e) => setItem(i, { qty: e.target.value })} /></Td>
                <Td className="w-32"><input aria-label={`Estimated unit cost of line ${i + 1}`} required {...POSITIVE} inputMode="decimal" className={`${cell} text-right`} value={it.unitCost} onChange={(e) => setItem(i, { unitCost: e.target.value })} /></Td>
                <Td className="w-32"><input aria-label={`Unit price of line ${i + 1}`} required {...POSITIVE} inputMode="decimal" className={`${cell} text-right`} value={it.unitPrice} onChange={(e) => setItem(i, { unitPrice: e.target.value })} /></Td>
                <Td num>{money((Number(it.qty) || 0) * (Number(it.unitPrice) || 0))}</Td>
                <Td>
                  {items.length > 1 && (
                    <Button variant="ghost" size="icon" aria-label={`Remove line ${i + 1}`} onClick={() => setItems(items.filter((_, j) => j !== i))}>
                      <Trash2 className="size-3.5" />
                    </Button>
                  )}
                </Td>
              </tr>
            ))}
          </LineTable>
        </Panel>
        <Button className="self-start" onClick={() => setItems([...items, blankLine])}>
          <Plus aria-hidden="true" className="size-3.5" />
          Add item
        </Button>
      </form>
    </PageContainer>
  );
}
