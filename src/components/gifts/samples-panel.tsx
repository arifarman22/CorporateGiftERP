"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { date, LineTable, money, Panel, post, put, qty, Status, Td, useAction } from "@/components/erp/kit";
import { options, useLookups } from "@/components/erp/lookups";
import { PaidFromField } from "@/components/erp/money-fields";
import { WithCreate } from "@/components/erp/quick-create";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { CheckboxField, SearchSelectField, SelectField, TextAreaField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { todayIso } from "@/lib/validation";
import { NUMBER, POSITIVE } from "@/lib/form-check";

export interface Sample {
  id: string;
  no: string;
  description: string;
  qty: number;
  cost: number;
  addToPrice: boolean;
  paidFrom: string;
  status: string;
  requestedAt: string;
  receivedAt: string | null;
  decidedAt: string | null;
  customerFeedback: string | null;
  notes: string | null;
  supplier: { id: string; name: string } | null;
}

/**
 * Samples for an inquiry: status, cost and customer feedback (blueprint §03). New ones are requested
 * while the inquiry is open; those there can always be updated, so that their cost is recorded.
 */
export function SamplesPanel({ inquiryId, samples, open, editable, onChange }: { inquiryId: string; samples: Sample[]; open: boolean; editable: boolean; onChange: () => void }) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Sample | null>(null);
  return (
    <Panel
      title="Samples"
      flush
      actions={
        open && editable && (
          <Button size="sm" onClick={() => setAdding(true)}>
            <Plus aria-hidden="true" className="size-3.5" />
            Request sample
          </Button>
        )
      }
    >
      {samples.length === 0 ? (
        <p className="p-4 text-[13px] text-ink-faint">No samples requested.</p>
      ) : (
        <LineTable head={["Sample", "Supplier", "Qty", "Price", "Status", "Customer feedback", ""]}>
          {samples.map((s) => (
            <tr key={s.id}>
              <Td>
                <span className="font-mono text-xs font-semibold">{s.no}</span>
                <span className="block">{s.description}</span>
                <span className="text-xs text-ink-faint">Requested {date(s.requestedAt)}</span>
              </Td>
              <Td>{s.supplier?.name ?? "—"}</Td>
              <Td num>{qty(s.qty)}</Td>
              <Td num>{money(s.cost)}<span className="block text-xs text-ink-faint">{s.addToPrice ? "in the quotation price" : "not in the price"}</span></Td>
              <Td>
                <Status status={s.status} />
              </Td>
              <Td className="max-w-64 text-ink-muted">{s.customerFeedback ?? ""}</Td>
              <Td>
                {editable && (
                  <Button size="sm" onClick={() => setEditing(s)}>
                    Update
                  </Button>
                )}
              </Td>
            </tr>
          ))}
        </LineTable>
      )}
      {adding && <NewSample inquiryId={inquiryId} onClose={(saved) => { setAdding(false); if (saved) onChange(); }} />}
      {editing && <UpdateSample sample={editing} onClose={(saved) => { setEditing(null); if (saved) onChange(); }} />}
    </Panel>
  );
}

function NewSample({ inquiryId, onClose }: { inquiryId: string; onClose: (saved: boolean) => void }) {
  const lookups = useLookups();
  const { pending, act } = useAction();
  const [f, setF] = useState({ supplierId: "", description: "", qty: "1", cost: "0", addToPrice: true, paidFrom: "PAYABLE", accountId: "", requestedAt: todayIso(), notes: "" });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  return (
    <Dialog
      open
      size="lg"
      title="Request a sample"
      onClose={() => onClose(false)}
      onSubmit={async (e) => {
        e.preventDefault();
        if (await act("save", () => post("/api/gifts/samples", { ...f, inquiryId }), "Sample requested")) onClose(true);
      }}
      footer={
        <>
          <Button onClick={() => onClose(false)}>Cancel</Button>
          <Button type="submit" variant="primary" loading={pending === "save"}>
            Save
          </Button>
        </>
      }
    >
      <FieldGrid>
        <TextField label="Description" required value={f.description} onChange={(e) => set({ description: e.target.value })} className="md:col-span-2" />
        <WithCreate kind="supplier" onCreated={(supplierId) => set({ supplierId })}>
          <SearchSelectField label="Supplier" required={f.paidFrom === "PAYABLE" && Number(f.cost) > 0} value={f.supplierId} options={[{ value: "", label: "None" }, ...options(lookups?.suppliers)]} onChange={(e) => set({ supplierId: e.target.value })} />
        </WithCreate>
        <TextField label="Requested on" type="date" required value={f.requestedAt} onChange={(e) => set({ requestedAt: e.target.value })} />
        <TextField label="Quantity" required {...POSITIVE} inputMode="decimal" value={f.qty} onChange={(e) => set({ qty: e.target.value })} />
        <TextField label="Sample price (BDT)" {...NUMBER} inputMode="decimal" value={f.cost} onChange={(e) => set({ cost: e.target.value })} hint="Total for the quantity. Posted to sample costs when the sample is received" />
        <PaidFromField value={f} amount={f.cost} lookups={lookups} onChange={set} />
        <CheckboxField label="Add the sample price to the next quotation" checked={f.addToPrice} onChange={(e) => set({ addToPrice: e.target.checked })} />
        <TextAreaField label="Notes" value={f.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} />
      </FieldGrid>
    </Dialog>
  );
}

function UpdateSample({ sample, onClose }: { sample: Sample; onClose: (saved: boolean) => void }) {
  const lookups = useLookups();
  const { pending, act } = useAction();
  const requested = sample.status === "REQUESTED";
  const [f, setF] = useState({ status: sample.status, supplierId: sample.supplier?.id ?? "", date: todayIso(), cost: String(sample.cost), addToPrice: sample.addToPrice, customerFeedback: sample.customerFeedback ?? "", notes: sample.notes ?? "" });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const neverReceived = f.status === "REJECTED" && (requested || (!sample.receivedAt && sample.cost === 0));
  const priceHint = neverReceived ? "Rejected before it was received, so nothing is posted. If you have to pay for it, save it as Received first" : requested ? undefined : "The price is posted and locked";
  return (
    <Dialog
      open
      title={`Update ${sample.no}`}
      onClose={() => onClose(false)}
      onSubmit={async (e) => {
        e.preventDefault();
        if (await act("save", () => put(`/api/gifts/samples/${sample.id}`, f), "Sample updated")) onClose(true);
      }}
      footer={
        <>
          <Button onClick={() => onClose(false)}>Cancel</Button>
          <Button type="submit" variant="primary" loading={pending === "save"}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <SelectField
          label="Status" required
          value={f.status}
          options={["REQUESTED", "RECEIVED", "APPROVED", "REJECTED"].map((s) => ({ value: s, label: s.charAt(0) + s.slice(1).toLowerCase() }))}
          onChange={(e) => set({ status: e.target.value })}
        />
        <TextField label="Date" type="date" required value={f.date} onChange={(e) => set({ date: e.target.value })} />
        {requested && !neverReceived && (
          <WithCreate kind="supplier" onCreated={(supplierId) => set({ supplierId })}>
            <SearchSelectField label="Supplier" required={f.status !== "REQUESTED" && sample.paidFrom === "PAYABLE" && Number(f.cost) > 0} value={f.supplierId} options={[...(sample.supplier ? [] : [{ value: "", label: "None" }]), ...options(lookups?.suppliers)]} onChange={(e) => set({ supplierId: e.target.value })} />
          </WithCreate>
        )}
        <TextField label="Final price (BDT)" inputMode="decimal" value={neverReceived ? "0" : f.cost} disabled={!requested || neverReceived} hint={priceHint} onChange={(e) => set({ cost: e.target.value })} />
        {!neverReceived && <CheckboxField label="Add the sample price to the next quotation" checked={f.addToPrice} onChange={(e) => set({ addToPrice: e.target.checked })} />}
        <TextAreaField label="Customer feedback" value={f.customerFeedback} onChange={(e) => set({ customerFeedback: e.target.value })} rows={3} />
        <TextAreaField label="Notes" value={f.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} />
      </div>
    </Dialog>
  );
}
