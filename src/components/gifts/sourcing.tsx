"use client";

import { AlertTriangle, CheckCircle2, Plus, Scale, Trash2 } from "lucide-react";
import { useState } from "react";
import { date, del, LineTable, money, Num, Panel, post, qty, Td, useAction } from "@/components/erp/kit";
import { CurrencyFields, useDayRate } from "@/components/erp/currency-fields";
import { options, useLookups } from "@/components/erp/lookups";
import { WithCreate } from "@/components/erp/quick-create";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { SearchSelectField, SelectField, TextAreaField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { cn } from "@/lib/cn";
import { COST_FIELDS, unitCost } from "./inquiry-form";
import { NUMBER, plainNumber, POSITIVE } from "@/lib/form-check";
import { costsFor, IMPORT_COSTS, type ImportBasis, importCostLines, type ImportCostId, type ImportCosts, isLocalCost, landedPrice as landed, supplierPrice } from "@/lib/import-costs";
import { SUPPLIER_TYPES, type SupplierType } from "@/lib/supplier-type";
import { todayIso } from "@/lib/validation";

export interface Offer {
  id: string;
  supplierId: string;
  supplier: { id: string; name: string; code: string; type: SupplierType };
  offerDate: string | null;
  importCosts: ImportCosts | null;
  /** Costs of one piece on top of the supplier's price, BDT. */
  importCost: number;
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

const expired = (o: Offer) => !!o.validUntil && o.validUntil.slice(0, 10) < new Date().toISOString().slice(0, 10);

/** The costs of an offer, one a line; freight with the USD it was typed in. */
const costText = (o: Offer) =>
  importCostLines(o.importCosts, supplierPrice(o))
    .map((l) => {
      const typed = o.importCosts?.lines.find((c) => c.id === l.id);
      return `${l.label}: ${money(l.perUnit)}${typed?.usdRate ? ` (${typed.value} USD ${typed.basis === "TOTAL" ? "in total" : "per piece"} @ ${typed.usdRate})` : ""}`;
    })
    .join("\n");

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
                {o.supplier.type === "IMPORTED" && <span className="block text-xs text-ink-faint">Imported</span>}
                {o.isSelected && o.allocatedQty !== null && <span className="text-xs text-ink-muted">Buying {qty(o.allocatedQty)}</span>}
              </Td>
              <Td num>
                {money(o.unitPrice)} {o.currency !== "BDT" && <span className="text-xs text-ink-faint">{o.currency} @ {o.exchangeRate}</span>}
                {o.offerDate && <span className="block text-xs text-ink-faint">{date(o.offerDate)}</span>}
              </Td>
              <Td num className={cn(cheapest !== null && landed(o) === cheapest && !expired(o) && (o.moq ?? 0) <= item.qty && "font-semibold text-success")}>
                {money(landed(o))}
                {o.importCost > 0 && (
                  <span className="block text-xs font-normal whitespace-nowrap text-ink-faint" title={costText(o)}>
                    {money(supplierPrice(o))} + costs {money(o.importCost)}
                  </span>
                )}
              </Td>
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
      {adding && <OfferDialog itemId={item.id} itemQty={item.qty} onClose={(saved) => { setAdding(false); if (saved) onChange(); }} />}
      {choosing && <SelectDialog item={item} cheapest={cheapest} onClose={(saved) => { setChoosing(false); if (saved) onChange(); }} />}
    </Panel>
  );
}

/** What one cost is typed as. */
const BASES: { value: ImportBasis; label: string }[] = [
  { value: "TOTAL", label: "BDT in total" },
  { value: "UNIT", label: "BDT per piece" },
  { value: "PERCENT", label: "% of the value" },
];
const USD_BASES: typeof BASES = [
  { value: "UNIT", label: "USD per piece" },
  { value: "TOTAL", label: "USD in total" },
];

type ImportDraft = Record<ImportCostId, { value: string; basis: ImportBasis }>;

interface OfferCostFieldsProps {
  imported: boolean;
  draft: ImportDraft;
  qty: string;
  costs: ImportCosts;
  /** BDT for one piece, as paid to the supplier. */
  price: number;
  usd: { rate: string; locked: boolean; hint?: string; error?: string; onChange: (rate: string) => void };
  onChange: (d: ImportDraft) => void;
  onQty: (v: string) => void;
}

/**
 * Every cost on top of the supplier's price; the price per piece follows while typing. Imported goods
 * first get their own total (price and import costs), then the other costs are added to it.
 */
function OfferCostFields({ imported, draft, qty: shipment, costs, price, usd, onChange, onQty }: OfferCostFieldsProps) {
  const lines = importCostLines(costs, price);
  const perUnit = (id: ImportCostId) => lines.find((l) => l.id === id)?.perUnit ?? 0;
  const sum = (local: boolean) => lines.filter((l) => isLocalCost(l.id) === local).reduce((t, l) => t + l.perUnit, 0);
  const [importTotal, otherTotal] = [sum(false), sum(true)];
  const cell = "h-9 w-full rounded border border-line-strong bg-surface px-2 text-[13px]";
  const box = "flex flex-col gap-3 rounded border border-line bg-control/40 p-3 md:col-span-2";
  const head = ["Cost", "Amount", "Given as", "BDT / piece"];
  const sumRow = (label: string, value: number, className?: string) => (
    <tr className={className}>
      <Td colSpan={3}>{label}</Td>
      <Td num>{money(value)}</Td>
    </tr>
  );
  const rows = (local: boolean) =>
    costsFor(imported).filter((c) => isLocalCost(c.id) === local).map((c) => (
      <tr key={c.id}>
        <Td className="min-w-40">{c.label}</Td>
        <Td className="w-32">
          <input aria-label={`${c.label}, amount`} {...NUMBER} inputMode="decimal" placeholder="0" className={cn(cell, "text-right tabular-nums")} value={draft[c.id].value} onChange={(e) => onChange({ ...draft, [c.id]: { ...draft[c.id], value: e.target.value } })} />
        </Td>
        <Td className="w-40">
          <select aria-label={`${c.label}, given as`} className={cell} value={draft[c.id].basis} onChange={(e) => onChange({ ...draft, [c.id]: { ...draft[c.id], basis: e.target.value as ImportBasis } })}>
            {(c.id === "freight" ? USD_BASES : BASES).map((b) => (
              <option key={b.value} value={b.value}>{b.label}</option>
            ))}
          </select>
        </Td>
        <Td num>{money(perUnit(c.id))}</Td>
      </tr>
    ));
  const pieces = <TextField label={imported ? "Pieces in the shipment" : "Pieces"} required {...POSITIVE} inputMode="decimal" value={shipment} onChange={(e) => onQty(e.target.value)} hint="Totals are shared over them" className="w-44" />;
  return (
    <>
      {imported && (
        <section aria-label="Import costs" className={box}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="max-w-sm">
              <h3 className="text-[13px] font-semibold text-ink">Import costs</h3>
              <p className="text-xs text-ink-faint">Leave out what does not apply or is already in the supplier&apos;s price. Freight is in USD, the rest in BDT. Duty and advance tax are on goods, freight and insurance; VAT is on that and the duty.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <TextField label="USD rate to BDT, for freight" required={costs.lines.some((l) => l.id === "freight")} {...POSITIVE} inputMode="decimal" disabled={usd.locked} value={usd.rate} onChange={(e) => usd.onChange(e.target.value)} hint={usd.locked ? "The rate of the offer above" : usd.hint} error={usd.rate ? undefined : usd.error} className="w-52" />
              {pieces}
            </div>
          </div>
          <LineTable
            head={head}
            foot={
              <>
                {sumRow("Price of the supplier", price)}
                {sumRow("Import costs", importTotal)}
                {sumRow("Total imported cost", price + importTotal, "text-base")}
              </>
            }
          >
            {rows(false)}
          </LineTable>
        </section>
      )}
      <section aria-label="Other costs" className={box}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-[13px] font-semibold text-ink">Other costs</h3>
            <p className="text-xs text-ink-faint">{imported ? "Added to the total imported cost. A percentage is of the supplier's price." : "Leave out what does not apply or is already in the supplier's price."}</p>
          </div>
          {!imported && pieces}
        </div>
        <LineTable
          head={head}
          foot={
            <>
              {sumRow(imported ? "Total imported cost" : "Price of the supplier", price + importTotal)}
              {sumRow("Other costs", otherTotal)}
              {sumRow("Offer price in our warehouse", price + importTotal + otherTotal, "text-base")}
            </>
          }
        >
          {rows(true)}
        </LineTable>
      </section>
    </>
  );
}

function OfferDialog({ itemId, itemQty, onClose }: { itemId: string; itemQty: number; onClose: (saved: boolean) => void }) {
  const lookups = useLookups();
  const { pending, act } = useAction();
  const [f, setF] = useState({ supplierId: "", offerDate: todayIso(), unitPrice: "", currency: "BDT", exchangeRate: "1", moq: "", leadTimeDays: "", validUntil: "", quality: "", terms: "", notes: "" });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const [type, setType] = useState("");
  const [draft, setDraft] = useState(() => Object.fromEntries(IMPORT_COSTS.map((c) => [c.id, { value: "", basis: c.basis }])) as ImportDraft);
  const [shipment, setShipment] = useState(String(itemQty));
  const suppliers = lookups?.suppliers.filter((s) => !type || s.type === type);
  const imported = (lookups?.suppliers.find((s) => s.id === f.supplierId)?.type ?? type) === "IMPORTED";
  const number = (v: string) => Number(plainNumber(v)) || 0;
  // Freight is in USD: at the rate of the offer's day, or that of the offer itself when it is in USD too.
  const inUsd = f.currency === "USD";
  const [freightRate, setFreightRate] = useState("");
  const dayRate = useDayRate("USD", f.offerDate, setFreightRate, !imported || inUsd);
  const usdRate = inUsd ? f.exchangeRate : freightRate;
  const costs: ImportCosts = { qty: number(shipment), lines: costsFor(imported).map((c) => ({ id: c.id, value: number(draft[c.id].value), basis: draft[c.id].basis, ...(c.id === "freight" && { usdRate: number(usdRate) }) })).filter((l) => l.value > 0) };
  return (
    <Dialog
      open
      size="xl"
      title="Supplier offer"
      onClose={() => onClose(false)}
      onSubmit={async (e) => {
        e.preventDefault();
        const body = { ...f, moq: f.moq || null, leadTimeDays: f.leadTimeDays || null, quality: f.quality || null, validUntil: f.validUntil || null, importCosts: costs.lines.length ? costs : null };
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
        <SelectField label="Supplier type" value={type} options={[{ value: "", label: "Local and imported" }, ...SUPPLIER_TYPES.map((t) => ({ value: t.value, label: `${t.label} (${t.series} …)` }))]} onChange={(e) => { setType(e.target.value); if (e.target.value && lookups?.suppliers.find((s) => s.id === f.supplierId)?.type !== e.target.value) set({ supplierId: "" }); }} hint="Imported suppliers also ask for freight, duty and tax" />
        <WithCreate kind="supplier" onCreated={(supplierId) => { setType(""); set({ supplierId }); }}>
          <SearchSelectField label="Supplier" required value={f.supplierId} options={[{ value: "", label: "Choose a supplier" }, ...options(suppliers)]} onChange={(e) => set({ supplierId: e.target.value })} />
        </WithCreate>
        <TextField label="Date of the offer" type="date" required max={todayIso()} value={f.offerDate} onChange={(e) => set({ offerDate: e.target.value })} hint="The exchange rate is that of this day" />
        <TextField label="Unit price" required {...NUMBER} inputMode="decimal" value={f.unitPrice} onChange={(e) => set({ unitPrice: e.target.value })} />
        <CurrencyFields currency={f.currency} rate={f.exchangeRate} date={f.offerDate} onChange={set} />
        <OfferCostFields imported={imported} draft={draft} qty={shipment} costs={costs} price={supplierPrice({ unitPrice: number(f.unitPrice), exchangeRate: number(f.exchangeRate) })} usd={{ rate: usdRate, locked: inUsd, ...dayRate, onChange: setFreightRate }} onChange={setDraft} onQty={setShipment} />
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
