"use client";

import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { chosenCompany, CompanyField, CompanyFilter, type CompanyName } from "@/components/erp/company-field";
import { Bar, date, LineTable, ListPage, money, Num, post, Status, Td, useAction } from "@/components/erp/kit";
import { WithCreate } from "@/components/erp/quick-create";
import { options, useLookups } from "@/components/erp/lookups";
import { NO_TERMS, PoAmountFields, PoTermFields, termsBody } from "@/components/purchase/po-terms";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { SearchSelectField, TextAreaField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { useSession } from "@/lib/auth/session";
import { todayIso } from "@/lib/validation";
import { POSITIVE } from "@/lib/form-check";
import { poTotals } from "@/lib/po-total";

interface Row {
  id: string;
  no: string;
  date: string;
  expectedDate: string | null;
  status: string;
  supplier: { name: string };
  company: CompanyName;
  giftOrder: { id: string; no: string; customerPoNo: string | null } | null;
  total: number;
  paid: number;
  due: number;
  receivedPct: number;
}

export default function PurchaseOrdersPage() {
  const { can } = useSession();
  const [creating, setCreating] = useState(false);
  const [companyId, setCompanyId] = useState("");
  const today = todayIso();
  return (
    <>
      <ListPage<Row>
        title="Purchase orders"
        subtitle="Supplier orders for gift orders and for stock. Orders wait for the approval stages set up in Settings."
        endpoint="/api/purchase/orders"
        actions={
          can("purchase:create") && (
            <Button variant="primary" onClick={() => setCreating(true)}>
              <Plus aria-hidden="true" className="size-3.5" />
              Stock purchase
            </Button>
          )
        }
        rowFilter={(r) => !companyId || r.company.id === companyId}
        above={(rows) => <CompanyFilter rows={rows} value={companyId} onChange={setCompanyId} />}
        rowHref={(r) => `/purchase/orders/${r.id}`}
        rowLabel={(r) => r.no}
        searchText={(r) => `${r.no} ${r.supplier.name} ${r.company.name} ${r.giftOrder?.no ?? ""} ${r.giftOrder?.customerPoNo ?? ""} ${r.status}`}
        poOf={(r) => [r.no, ...(r.giftOrder?.customerPoNo ? [r.giftOrder.customerPoNo] : [])]}
        searchPlaceholder="Search PO, order or supplier…"
        columns={[
          { id: "no", header: "PO", cell: (r) => <span className="font-mono text-xs font-semibold">{r.no}</span>, sortValue: (r) => r.no },
          { id: "date", header: "Date", cell: (r) => date(r.date), sortValue: (r) => r.date, hideBelow: "sm" },
          { id: "supplier", header: "Supplier", cell: (r) => r.supplier.name, sortValue: (r) => r.supplier.name },
          { id: "company", header: "Ordered By", cell: (r) => r.company.name, sortValue: (r) => r.company.name, hideBelow: "lg" },
          { id: "for", header: "For", cell: (r) => (r.giftOrder ? <span className="flex flex-col"><span className="font-mono text-xs">{r.giftOrder.no}</span>{r.giftOrder.customerPoNo && <span className="text-xs text-ink-faint">PO {r.giftOrder.customerPoNo}</span>}</span> : <span className="text-ink-faint">Stock</span>), hideBelow: "md" },
          { id: "expected", header: "Expected", cell: (r) => (r.expectedDate ? <span className={["ORDERED", "PARTIALLY_RECEIVED"].includes(r.status) && r.expectedDate.slice(0, 10) < today ? "font-medium text-danger" : ""}>{date(r.expectedDate)}</span> : "—"), sortValue: (r) => r.expectedDate ?? "", hideBelow: "md" },
          { id: "total", header: "Value", cell: (r) => <Num>{money(r.total)}</Num>, sortValue: (r) => r.total, className: "text-right" },
          { id: "due", header: "Supplier due", cell: (r) => <Num tone={r.due > 0 ? undefined : "muted"}>{money(r.due)}</Num>, sortValue: (r) => r.due, className: "text-right", hideBelow: "md" },
          { id: "received", header: "Received", cell: (r) => <Bar value={r.receivedPct} />, sortValue: (r) => r.receivedPct, hideBelow: "lg" },
          { id: "status", header: "Status", cell: (r) => <Status status={r.status} />, sortValue: (r) => r.status },
        ]}
      />
      {creating && <StockPoDialog onClose={() => setCreating(false)} />}
    </>
  );
}

/** A PO for stock (not tied to a gift order). */
function StockPoDialog({ onClose }: { onClose: () => void }) {
  const lookups = useLookups();
  const router = useRouter();
  const { pending, act } = useAction();
  const [f, setF] = useState({ supplierId: "", companyId: "", date: todayIso(), expectedDate: "", notes: "" });
  const [items, setItems] = useState([{ productId: "", description: "", qty: "1", unitCost: "0" }]);
  const setItem = (i: number, p: Partial<(typeof items)[number]>) => setItems((rows) => rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const [terms, setTerms] = useState(NO_TERMS);
  const total = poTotals({ ...terms, items }).grand;
  const cell = "h-9 w-full rounded border border-line-strong bg-surface px-2 text-[13px]";
  return (
    <Dialog
      open
      size="2xl"
      title="Stock purchase order"
      onClose={onClose}
      onSubmit={async (e) => {
        e.preventDefault();
        const po = await act("save", () => post<{ id: string }>("/api/purchase/orders", { ...termsBody(terms), ...f, companyId: chosenCompany(lookups, f.companyId), expectedDate: f.expectedDate || null, items }), "Purchase order created");
        if (po) router.push(`/purchase/orders/${po.id}`);
      }}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" loading={pending === "save"}>
            Create PO · {money(total)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <FieldGrid className="lg:grid-cols-3">
          <WithCreate kind="supplier" onCreated={(supplierId) => setF((x) => ({ ...x, supplierId }))}>
            <SearchSelectField label="Supplier" required value={f.supplierId} options={[{ value: "", label: "Choose a supplier" }, ...options(lookups?.suppliers)]} onChange={(e) => setF({ ...f, supplierId: e.target.value })} />
          </WithCreate>
          <CompanyField lookups={lookups} value={f.companyId} hint="The PO is made in its name" onChange={(id) => setF((x) => ({ ...x, companyId: id }))} />
          <TextField label="PO date" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          <TextField label="Expected" type="date" value={f.expectedDate} onChange={(e) => setF({ ...f, expectedDate: e.target.value })} />
          <TextAreaField label="Notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={1} className="lg:col-span-2" />
        </FieldGrid>
        <LineTable head={["Material Name *", "Description *", "Qty *", "Unit cost *", ""]}>
          {items.map((it, i) => (
            <tr key={i}>
              <Td className="min-w-56">
                <select aria-label={`Product of line ${i + 1}`} required className={cell} value={it.productId} onChange={(e) => { const p = lookups?.products.find((x) => x.id === e.target.value); setItem(i, { productId: e.target.value, description: it.description || p?.name || "", unitCost: it.unitCost !== "0" ? it.unitCost : String(p?.standardCost ?? 0) }); }}>
                  <option value="">Choose a product</option>
                  {options(lookups?.products).map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </Td>
              <Td className="min-w-48"><input aria-label={`Description of line ${i + 1}`} required className={cell} value={it.description} placeholder={lookups?.products.find((p) => p.id === it.productId)?.name} onChange={(e) => setItem(i, { description: e.target.value })} /></Td>
              <Td className="w-24"><input aria-label={`Quantity of line ${i + 1}`} required {...POSITIVE} inputMode="decimal" className={`${cell} text-right`} value={it.qty} onChange={(e) => setItem(i, { qty: e.target.value })} /></Td>
              <Td className="w-28"><input aria-label={`Unit cost of line ${i + 1}`} required {...POSITIVE} inputMode="decimal" className={`${cell} text-right`} value={it.unitCost} onChange={(e) => setItem(i, { unitCost: e.target.value })} /></Td>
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
        <WithCreate kind="packaging" label="New carton / packaging item" className="" onCreated={(productId) => setItems((rows) => [...rows.filter((r) => r.productId), { productId, description: "", qty: "1", unitCost: "0" }])}>
          <div>
            <Button onClick={() => setItems([...items, { productId: "", description: "", qty: "1", unitCost: "0" }])}>
              <Plus aria-hidden="true" className="size-3.5" />
              Add line
            </Button>
          </div>
        </WithCreate>
        <PoAmountFields value={terms} onChange={setTerms} />
        <details>
          <summary className="cursor-pointer text-[13px] font-medium">Conditions on the purchase order</summary>
          <div className="mt-3">
            <PoTermFields value={terms} onChange={setTerms} />
          </div>
        </details>
        <p className="text-xs text-ink-faint">Cartons and other packaging can be bought here too. Everything goes into stock when it is received on the purchase order.</p>
      </div>
    </Dialog>
  );
}
