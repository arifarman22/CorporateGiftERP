"use client";

import { AlertTriangle, CheckCircle2, Plus, Scale, Trash2 } from "lucide-react";
import { useState } from "react";
import { date, del, LineTable, money, Num, Panel, post, qty, Td, useAction } from "@/components/erp/kit";
import { options, useLookups } from "@/components/erp/lookups";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { SearchSelectField, TextAreaField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { cn } from "@/lib/cn";
import { COST_FIELDS, unitCost } from "./inquiry-form";
import { NUMBER, POSITIVE } from "@/lib/form-check";

export interface Offer {
  id: string;
  supplierId: string;
  supplier: { id: string; name: string };
  unitPrice: number;
  currency: string;
  exchangeRate: number;
  moq: number | null;
  leadTimeDays: number | null;
  validUntil: string | null;
  quality: number | null;
  terms: string | null;
  notes: string | null;
  isSelected: boolean;
  allocatedQty: number | null;
}

export interface InquiryItem {
  id: string;
  lineNo: number;
  description: string;
  specifications: string | null;
  brandingNotes: string | null;
  qty: number;
  selectionReason: string | null;
  purchaseVatPct: number | null;
  offers: Offer[];
  [cost: string]: unknown;
}

const landed = (o: Offer) => o.unitPrice * o.exchangeRate;
const expired = (o: Offer) => !!o.validUntil && o.validUntil.slice(0, 10) < new Date().toISOString().slice(0, 10);

/** One inquiry item: specification, cost sheet and supplier comparison (blueprint §03–04). */
export function SourcingItem({ item, editable, onChange }: { item: InquiryItem; editable: boolean; onChange: () => void }) {
  const [adding, setAdding] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const { pending, act } = useAction();
  // A price that starts above the needed quantity is not one we could buy at.
  const valid = item.offers.filter((o) => !expired(o) && (o.moq ?? 0) <= item.qty);
  const cheapest = valid.length ? Math.min(...valid.map(landed)) : null;
  const cost = unitCost(item as never);

  return (
    <Panel
      title={
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span>
            {item.lineNo}. {item.description}
          </span>
          <span className="text-xs font-normal text-ink-muted">× {qty(item.qty)}</span>
        </span>
      }
      actions={
        editable && (
          <>
            <Button size="sm" onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" className="size-3.5" />
              Add offer
            </Button>
            {item.offers.length > 0 && (
              <Button size="sm" variant="primary" onClick={() => setChoosing(true)}>
                <Scale aria-hidden="true" className="size-3.5" />
                Select supplier
              </Button>
            )}
          </>
        )
      }
      flush
    >
      <div className="grid gap-4 p-4 lg:grid-cols-[1fr_auto]">
        <div className="flex flex-col gap-1 text-[13px]">
          {item.specifications ? <p className="whitespace-pre-wrap text-ink">{item.specifications}</p> : <p className="flex items-center gap-1 text-warning"><AlertTriangle aria-hidden="true" className="size-3.5" />Specification missing</p>}
          {item.brandingNotes && <p className="text-ink-muted">Branding: {item.brandingNotes}</p>}
          {item.selectionReason && <p className="text-ink-muted">Supplier choice: {item.selectionReason}</p>}
        </div>
        <dl className="grid grid-cols-4 gap-x-4 gap-y-1 text-xs sm:grid-cols-8 lg:grid-cols-4">
          {COST_FIELDS.map(([k, label]) => (
            <div key={k} className="flex flex-col">
              <dt className="text-ink-faint">{k === "vatCost" ? (item.purchaseVatPct !== null ? `VAT ${item.purchaseVatPct}%` : "VAT") : label}</dt>
              <dd className="text-ink tabular-nums">{money(item[k])}</dd>
            </div>
          ))}
          <div className="col-span-4 mt-1 flex justify-between border-t border-line pt-1 sm:col-span-8 lg:col-span-4">
            <dt className="font-medium text-ink-muted">Unit cost</dt>
            <dd className="font-semibold text-ink tabular-nums">{money(cost)}</dd>
          </div>
        </dl>
      </div>
      {item.offers.length > 0 && (
        <LineTable head={["Supplier", "Price", "BDT / unit", "MOQ", "Lead time", "Valid until", "Quality", "Terms", ""]}>
          {item.offers.map((o) => (
            <tr key={o.id} className={cn(o.isSelected && "bg-accent-soft/60")}>
              <Td>
                <span className="flex items-center gap-1.5 font-medium">
                  {o.isSelected && <CheckCircle2 aria-label="Selected" className="size-3.5 text-success" />}
                  {o.supplier.name}
                </span>
                {o.isSelected && o.allocatedQty !== null && <span className="text-xs text-ink-muted">Buying {qty(o.allocatedQty)}</span>}
              </Td>
              <Td num>
                {money(o.unitPrice)} {o.currency !== "BDT" && <span className="text-xs text-ink-faint">{o.currency} @ {o.exchangeRate}</span>}
              </Td>
              <Td num className={cn(cheapest !== null && landed(o) === cheapest && !expired(o) && (o.moq ?? 0) <= item.qty && "font-semibold text-success")}>{money(landed(o))}</Td>
              <Td num>{o.moq ? qty(o.moq) : "—"}</Td>
              <Td num>{o.leadTimeDays !== null ? `${o.leadTimeDays} d` : "—"}</Td>
              <Td className="whitespace-nowrap">{o.validUntil ? <span className={cn(expired(o) && "font-medium text-danger")}>{date(o.validUntil)}{expired(o) && " · expired"}</span> : "—"}</Td>
              <Td num>{o.quality ? `${o.quality}/5` : "—"}</Td>
              <Td className="max-w-48 text-xs text-ink-muted">{o.terms ?? ""}</Td>
              <Td>
                {editable && !o.isSelected && (
                  <Button variant="ghost" size="icon" aria-label={`Remove offer from ${o.supplier.name}`} loading={pending === o.id} onClick={() => void act(o.id, () => del(`/api/gifts/offers/${o.id}`), "Offer removed").then(onChange)}>
                    <Trash2 className="size-3.5" />
                  </Button>
                )}
              </Td>
            </tr>
          ))}
        </LineTable>
      )}
      {adding && <OfferDialog itemId={item.id} onClose={(saved) => { setAdding(false); if (saved) onChange(); }} />}
      {choosing && <SelectDialog item={item} cheapest={cheapest} onClose={(saved) => { setChoosing(false); if (saved) onChange(); }} />}
    </Panel>
  );
}

function OfferDialog({ itemId, onClose }: { itemId: string; onClose: (saved: boolean) => void }) {
  const lookups = useLookups();
  const { pending, act } = useAction();
  const [f, setF] = useState({ supplierId: "", unitPrice: "", currency: "BDT", exchangeRate: "1", moq: "", leadTimeDays: "", validUntil: "", quality: "", terms: "", notes: "" });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  return (
    <Dialog
      open
      size="lg"
      title="Supplier offer"
      onClose={() => onClose(false)}
      onSubmit={async (e) => {
        e.preventDefault();
        const body = { ...f, moq: f.moq || null, leadTimeDays: f.leadTimeDays || null, quality: f.quality || null, validUntil: f.validUntil || null };
        if (await act("save", () => post(`/api/gifts/inquiry-items/${itemId}/offers`, body), "Offer added")) onClose(true);
      }}
      footer={
        <>
          <Button onClick={() => onClose(false)}>Cancel</Button>
          <Button type="submit" variant="primary" loading={pending === "save"}>
            Add offer
          </Button>
        </>
      }
    >
      <FieldGrid>
        <SearchSelectField label="Supplier" required value={f.supplierId} options={[{ value: "", label: "Choose a supplier" }, ...options(lookups?.suppliers)]} onChange={(e) => set({ supplierId: e.target.value })} className="md:col-span-2" />
        <TextField label="Unit price" required {...NUMBER} inputMode="decimal" value={f.unitPrice} onChange={(e) => set({ unitPrice: e.target.value })} />
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Currency" required minLength={3} value={f.currency} maxLength={3} onChange={(e) => set({ currency: e.target.value.toUpperCase(), exchangeRate: e.target.value.toUpperCase() === "BDT" ? "1" : f.exchangeRate })} />
          <TextField label="Rate to BDT" required {...POSITIVE} inputMode="decimal" value={f.exchangeRate} disabled={f.currency === "BDT"} onChange={(e) => set({ exchangeRate: e.target.value })} />
        </div>
        <TextField label="Price from quantity (MOQ)" inputMode="decimal" value={f.moq} onChange={(e) => set({ moq: e.target.value })} />
        <TextField label="Lead time (days)" inputMode="numeric" value={f.leadTimeDays} onChange={(e) => set({ leadTimeDays: e.target.value })} />
        <TextField label="Valid until" type="date" value={f.validUntil} onChange={(e) => set({ validUntil: e.target.value })} />
        <TextField label="Quality (1–5)" inputMode="numeric" value={f.quality} onChange={(e) => set({ quality: e.target.value })} />
        <TextAreaField label="Terms" value={f.terms} onChange={(e) => set({ terms: e.target.value })} rows={2} />
        <TextAreaField label="Notes" value={f.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} />
      </FieldGrid>
    </Dialog>
  );
}

/** Split the item's quantity across offers; a dearer choice than the cheapest valid offer needs a reason. */
function SelectDialog({ item, cheapest, onClose }: { item: InquiryItem; cheapest: number | null; onClose: (saved: boolean) => void }) {
  const { pending, act } = useAction();
  const [split, setSplit] = useState<Record<string, string>>(() => {
    // Nothing chosen yet: propose the whole quantity from the cheapest offer that can supply it.
    const chosen = item.offers.some((o) => o.isSelected);
    const best = chosen ? undefined : item.offers.find((o) => !expired(o) && (o.moq ?? 0) <= item.qty && landed(o) === cheapest);
    return Object.fromEntries(item.offers.map((o) => [o.id, o.isSelected ? String(o.allocatedQty ?? item.qty) : o === best ? String(item.qty) : ""]));
  });
  const [reason, setReason] = useState(item.selectionReason ?? "");
  const chosen = item.offers.filter((o) => Number(split[o.id]) > 0);
  const total = chosen.reduce((t, o) => t + Number(split[o.id]), 0);
  const dearer = cheapest !== null && chosen.some((o) => landed(o) > cheapest + 1e-9);
  const short = chosen.filter((o) => Number(split[o.id]) < (o.moq ?? 0));
  const open = item.qty - total;
  /** Gives an offer what the other offers leave open. */
  const fill = (id: string) => setSplit((s) => ({ ...s, [id]: String(Math.max(0, Math.round((item.qty - chosen.filter((o) => o.id !== id).reduce((t, o) => t + Number(s[o.id]), 0)) * 1000) / 1000)) }));
  const avg = total ? chosen.reduce((t, o) => t + Number(split[o.id]) * landed(o), 0) / total : 0;

  return (
    <Dialog
      open
      size="lg"
      title={`Select supplier — ${item.description}`}
      description={`Split ${qty(item.qty)} between one or more offers.`}
      onClose={() => onClose(false)}
      onSubmit={async (e) => {
        e.preventDefault();
        const body = { selections: chosen.map((o) => ({ offerId: o.id, qty: Number(split[o.id]) })), reason: reason || null };
        if (await act("save", () => post(`/api/gifts/inquiry-items/${item.id}/selection`, body), "Supplier selection saved")) onClose(true);
      }}
      footer={
        <>
          <Button onClick={() => onClose(false)}>Cancel</Button>
          <Button type="submit" variant="primary" loading={pending === "save"} disabled={Math.abs(total - item.qty) > 1e-9}>
            Save selection
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <LineTable head={["Supplier", "BDT / unit", "From qty (MOQ)", "Valid", "Quantity", ""]}>
          {item.offers.map((o) => (
            <tr key={o.id}>
              <Td>{o.supplier.name}</Td>
              <Td num className={cn(cheapest !== null && landed(o) === cheapest && "font-semibold text-success")}>{money(landed(o))}</Td>
              <Td num className={cn((o.moq ?? 0) > item.qty && "text-warning")}>{o.moq ? qty(o.moq) : "—"}</Td>
              <Td>{expired(o) ? <span className="text-danger">Expired</span> : "Yes"}</Td>
              <Td className="w-32">
                <input
                  aria-label={`Quantity from ${o.supplier.name}`}
                  inputMode="decimal"
                  className="h-9 w-full rounded border border-line-strong bg-surface px-2 text-right text-[13px] tabular-nums"
                  value={split[o.id]}
                  onChange={(e) => setSplit((s) => ({ ...s, [o.id]: e.target.value }))}
                />
              </Td>
              <Td>
                <Button size="sm" aria-label={`Buy the rest from ${o.supplier.name}`} onClick={() => fill(o.id)}>
                  Rest
                </Button>
              </Td>
            </tr>
          ))}
        </LineTable>
        <p className={cn("text-[13px]", Math.abs(total - item.qty) > 1e-9 ? "text-danger" : "text-ink-muted")}>
          Allocated {qty(total)} of {qty(item.qty)}{Math.abs(open) > 1e-9 && (open > 0 ? ` · ${qty(open)} still to give to a supplier` : ` · ${qty(-open)} too many`)} · weighted cost {money(avg)} per unit
        </p>
        <TextAreaField
          label="Reason for choice"
          required={dearer || short.length > 0}
          hint={dearer ? "Needed because a dearer offer than the cheapest valid one is chosen." : short.length > 0 ? `Needed because ${short.map((o) => `${o.supplier.name}'s price starts from ${qty(o.moq)}`).join(" and ")}.` : "Optional"}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
        />
      </div>
    </Dialog>
  );
}

export function NumCell({ v }: { v: number }) {
  return <Num>{money(v)}</Num>;
}
