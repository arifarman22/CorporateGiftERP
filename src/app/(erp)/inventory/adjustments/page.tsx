"use client";

import { ArrowLeftRight, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { date, ListPage, money, Num, post, qty, useAction } from "@/components/erp/kit";
import { options, useLookups } from "@/components/erp/lookups";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { SearchSelectField, SelectField, TextAreaField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { useSession } from "@/lib/auth/session";
import { todayIso } from "@/lib/validation";
import { POSITIVE, SIGNED } from "@/lib/form-check";

interface Row {
  id: string;
  no: string;
  date: string;
  kind: string;
  qty: number;
  unitCost: number;
  reason: string;
  productName?: string;
  warehouseName?: string;
  toWarehouseName?: string | null;
}

export default function AdjustmentsPage() {
  const { can } = useSession();
  const [kind, setKind] = useState<null | "ADJUST" | "TRANSFER">(null);
  return (
    <ListPage<Row>
      title="Adjustments and transfers"
      subtitle="Stock counted differently from the system, write-offs and moves between warehouses. Each needs a reason and is posted to the ledger."
      endpoint="/api/inventory/adjustments"
      actions={(reload) =>
        can("inventory:approve") && (
          <>
            <Button onClick={() => setKind("TRANSFER")}>
              <ArrowLeftRight aria-hidden="true" className="size-3.5" />
              Transfer
            </Button>
            <Button variant="primary" onClick={() => setKind("ADJUST")}>
              <SlidersHorizontal aria-hidden="true" className="size-3.5" />
              Adjust stock
            </Button>
            {kind && <AdjustDialog kind={kind} onClose={(saved) => { setKind(null); if (saved) reload(); }} />}
          </>
        )
      }
      rowLabel={(r) => r.no}
      searchText={(r) => `${r.no} ${r.productName ?? ""} ${r.warehouseName ?? ""} ${r.reason}`}
      columns={[
        { id: "no", header: "No.", cell: (r) => <span className="font-mono text-xs font-semibold">{r.no}</span>, sortValue: (r) => r.no },
        { id: "date", header: "Date", cell: (r) => date(r.date), sortValue: (r) => r.date },
        { id: "kind", header: "Type", cell: (r) => (r.kind === "TRANSFER" ? "Transfer" : r.qty > 0 ? "Gain" : "Loss"), hideBelow: "sm" },
        { id: "product", header: "Product", cell: (r) => r.productName ?? "", sortValue: (r) => r.productName ?? "" },
        { id: "where", header: "Warehouse", cell: (r) => (r.kind === "TRANSFER" ? `${r.warehouseName} → ${r.toWarehouseName}` : r.warehouseName), hideBelow: "md" },
        { id: "qty", header: "Qty", cell: (r) => <Num tone={r.kind === "TRANSFER" ? undefined : r.qty < 0 ? "bad" : "good"}>{qty(r.qty)}</Num>, className: "text-right" },
        { id: "value", header: "Value", cell: (r) => <Num>{money(Math.abs(r.qty) * r.unitCost)}</Num>, className: "text-right", hideBelow: "lg" },
        { id: "reason", header: "Reason", cell: (r) => <span className="text-ink-muted">{r.reason}</span>, hideBelow: "md" },
      ]}
    />
  );
}

function AdjustDialog({ kind, onClose }: { kind: "ADJUST" | "TRANSFER"; onClose: (saved: boolean) => void }) {
  const lookups = useLookups();
  const { pending, act } = useAction();
  const [f, setF] = useState({ date: todayIso(), productId: "", warehouseId: "", toWarehouseId: "", qty: "", unitCost: "", reason: "" });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const wh = [{ value: "", label: "Choose" }, ...options(lookups?.warehouses)];
  return (
    <Dialog
      open
      size="lg"
      title={kind === "TRANSFER" ? "Transfer stock" : "Adjust stock"}
      description={kind === "ADJUST" ? "Positive quantity adds stock (found, count gain); negative removes it (lost, damaged, count loss)." : undefined}
      onClose={() => onClose(false)}
      onSubmit={async (e) => {
        e.preventDefault();
        const body = kind === "TRANSFER" ? { kind, date: f.date, productId: f.productId, warehouseId: f.warehouseId, toWarehouseId: f.toWarehouseId, qty: f.qty, reason: f.reason } : { kind, date: f.date, productId: f.productId, warehouseId: f.warehouseId, qty: f.qty, unitCost: f.unitCost || undefined, reason: f.reason };
        if (await act("save", () => post("/api/inventory/adjustments", body), "Stock updated")) onClose(true);
      }}
      footer={
        <>
          <Button onClick={() => onClose(false)}>Cancel</Button>
          <Button type="submit" variant="primary" loading={pending === "save"}>
            {kind === "TRANSFER" ? "Transfer" : "Post adjustment"}
          </Button>
        </>
      }
    >
      <FieldGrid>
        <SearchSelectField label="Product" required value={f.productId} options={[{ value: "", label: "Choose a product" }, ...options(lookups?.products)]} onChange={(e) => set({ productId: e.target.value })} className="md:col-span-2" />
        <SelectField label={kind === "TRANSFER" ? "From warehouse" : "Warehouse"} required value={f.warehouseId} options={wh} onChange={(e) => set({ warehouseId: e.target.value })} />
        {kind === "TRANSFER" ? <SelectField label="To warehouse" required value={f.toWarehouseId} options={wh} onChange={(e) => set({ toWarehouseId: e.target.value })} /> : <TextField label="Date" type="date" required value={f.date} onChange={(e) => set({ date: e.target.value })} />}
        <TextField label={kind === "TRANSFER" ? "Quantity" : "Quantity (+ / −)"} required {...(kind === "TRANSFER" ? POSITIVE : SIGNED)} inputMode="decimal" value={f.qty} onChange={(e) => set({ qty: e.target.value })} />
        {kind === "ADJUST" && Number(f.qty) > 0 && <TextField label="Unit cost" inputMode="decimal" value={f.unitCost} onChange={(e) => set({ unitCost: e.target.value })} hint="Empty = current average cost" />}
        {kind === "TRANSFER" && <TextField label="Date" type="date" required value={f.date} onChange={(e) => set({ date: e.target.value })} />}
        <TextAreaField label="Reason" required value={f.reason} onChange={(e) => set({ reason: e.target.value })} rows={2} className="md:col-span-2" />
      </FieldGrid>
    </Dialog>
  );
}
