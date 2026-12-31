"use client";

import { CalendarCheck, Plus } from "lucide-react";
import { useState } from "react";
import { CompanyChoice } from "@/components/erp/company-field";
import { FormDialog, type Close } from "@/components/erp/form-dialog";
import { date, LineTable, Loaded, money, Panel, post, Stat, Td, useAction, useApi } from "@/components/erp/kit";
import { useLookups, usualAccount } from "@/components/erp/lookups";
import { MoneyFields } from "@/components/erp/money-fields";
import { ReasonDialog } from "@/components/erp/reason-dialog";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { CheckboxField, TextField } from "@/components/ui/form-field";
import { useSession } from "@/lib/auth/session";
import { cn } from "@/lib/cn";
import { NUMBER, POSITIVE } from "@/lib/form-check";
import { addMonths, monthName } from "@/lib/months";
import { todayIso } from "@/lib/validation";

interface Asset {
  id: string;
  no: string;
  name: string;
  category: string;
  date: string;
  cost: number;
  salvage: number;
  lifeMonths: number;
  monthly: number;
  depreciated: number;
  bookValue: number;
  lastMonth: string | null;
  disposedAt: string | null;
  soldFor: number | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  company: { name: string };
}
type DialogState = null | "new" | "depreciate" | { sell: Asset } | { cancel: Asset };

const lastMonth = () => addMonths(new Date(`${todayIso()}T00:00:00Z`), -1).toISOString().slice(0, 7);

export default function AssetsPage() {
  const { can } = useSession();
  const { act } = useAction();
  const state = useApi<Asset[]>("/api/finance/assets");
  const [dialog, setDialog] = useState<DialogState>(null);
  const close: Close = (saved) => {
    setDialog(null);
    if (saved) state.reload();
  };
  return (
    <PageContainer>
      <PageHead
        title="Fixed assets"
        subtitle="Things used for years. Their cost becomes an expense in equal parts, month by month."
        actions={
          can("finance:create") && (
            <>
              <Button onClick={() => setDialog("depreciate")}>
                <CalendarCheck aria-hidden="true" className="size-3.5" />
                Post depreciation
              </Button>
              <Button variant="primary" onClick={() => setDialog("new")}>
                <Plus aria-hidden="true" className="size-3.5" />
                New asset
              </Button>
            </>
          )
        }
      />
      <Loaded state={state}>
        {(rows) => {
          const live = rows.filter((r) => !r.cancelledAt && !r.disposedAt);
          const sum = (of: (a: Asset) => number) => money(live.reduce((t, a) => t + of(a), 0));
          return (
            <div className="flex flex-col gap-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <Stat label="Cost" value={sum((a) => a.cost)} hint={`${live.length} in use`} />
                <Stat label="Depreciated so far" value={sum((a) => a.depreciated)} />
                <Stat label="Still worth" value={sum((a) => a.bookValue)} />
              </div>
              <Panel flush>
                {rows.length === 0 ? (
                  <p className="p-4 text-[13px] text-ink-faint">No assets yet. Add computers, furniture or vehicles, also those you had before this software.</p>
                ) : (
                  <LineTable head={["No.", "Asset", "Since", "Cost", "Per month", "Depreciated", "Still worth", "Posted up to", ""]}>
                    {rows.map((a) => (
                      <tr key={a.id} className={cn(a.cancelledAt && "text-ink-faint line-through")}>
                        <Td className="font-mono text-xs">{a.no}</Td>
                        <Td>
                          {a.name}
                          <span className="block text-xs text-ink-faint">{[a.category, a.company.name, `${a.lifeMonths} months`, a.cancelReason && `Cancelled: ${a.cancelReason}`].filter(Boolean).join(" · ")}</span>
                        </Td>
                        <Td>{date(a.date)}</Td>
                        <Td num>{money(a.cost)}</Td>
                        <Td num>{money(a.monthly)}</Td>
                        <Td num>{money(a.depreciated)}</Td>
                        <Td num className="font-semibold">{money(a.bookValue)}</Td>
                        <Td>{a.disposedAt ? `${a.soldFor ? `Sold for ${money(a.soldFor)}` : "Scrapped"} on ${date(a.disposedAt)}` : a.lastMonth ? monthName(a.lastMonth) : "—"}</Td>
                        <Td>
                          {!a.cancelledAt && !a.disposedAt && can("finance:approve") && (
                            <span className="flex gap-1.5">
                              <Button size="sm" onClick={() => setDialog({ sell: a })}>Sell / scrap</Button>
                              <Button size="sm" variant="ghost" onClick={() => setDialog({ cancel: a })}>Cancel entry</Button>
                            </span>
                          )}
                        </Td>
                      </tr>
                    ))}
                  </LineTable>
                )}
              </Panel>
            </div>
          );
        }}
      </Loaded>
      {dialog === "new" && <AssetDialog onClose={close} />}
      {dialog === "depreciate" && <DepreciationDialog onClose={close} />}
      {dialog && typeof dialog === "object" && "sell" in dialog && <SellDialog asset={dialog.sell} onClose={close} />}
      {dialog && typeof dialog === "object" && "cancel" in dialog && (
        <ReasonDialog title={`Cancel ${dialog.cancel.no}`} label="Why is it cancelled? The purchase and all its depreciation are taken back." confirm="Cancel entry" onClose={(reason) => { setDialog(null); if (reason) void act("cancel", () => post(`/api/finance/assets/${dialog.cancel.id}/cancel`, { reason }), "Asset cancelled").then(state.reload); }} />
      )}
    </PageContainer>
  );
}

function AssetDialog({ onClose }: { onClose: Close }) {
  const lookups = useLookups();
  const [f, setF] = useState({ name: "", category: "", companyId: "", date: todayIso(), cost: "", salvage: "", years: "5", owned: false, openingDepreciation: "", method: "BANK", accountId: "", notes: "" });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const months = Math.round((Number(f.years) || 0) * 12);
  const monthly = months > 0 ? ((Number(f.cost) || 0) - (Number(f.salvage) || 0)) / months : 0;
  return (
    <FormDialog
      title="New fixed asset"
      button="Save asset"
      size="xl"
      onSave={() => post("/api/finance/assets", { ...f, salvage: f.salvage || 0, openingDepreciation: f.openingDepreciation || 0, lifeMonths: months, accountId: f.owned ? null : f.accountId || usualAccount(lookups, f.method) })}
      onClose={onClose}
      below={monthly > 0 && <p className="text-[13px] text-ink-muted">Depreciation: <strong className="text-ink">{money(monthly)}</strong> a month for {months} months.</p>}
    >
      <TextField label="What is it?" required value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Laptop Dell 5440" />
      <TextField label="Category" required list="asset-categories" value={f.category} onChange={(e) => set({ category: e.target.value })} />
      <datalist id="asset-categories">{["Computer", "Furniture", "Vehicle", "Machine", "Office equipment", "Software"].map((c) => <option key={c} value={c} />)}</datalist>
      <TextField label={f.owned ? "Depreciate here from" : "Bought on"} type="date" required value={f.date} onChange={(e) => set({ date: e.target.value })} hint="The whole month counts" />
      <TextField label="Cost (BDT)" required {...POSITIVE} inputMode="decimal" value={f.cost} onChange={(e) => set({ cost: e.target.value })} />
      <TextField label="Years of use" required {...POSITIVE} inputMode="decimal" value={f.years} onChange={(e) => set({ years: e.target.value })} />
      <TextField label="Worth at the end (BDT)" {...NUMBER} inputMode="decimal" value={f.salvage} onChange={(e) => set({ salvage: e.target.value })} hint="Usually 0" />
      <CompanyChoice lookups={lookups} label="Belongs to" value={f.companyId} onChange={(companyId) => set({ companyId })} />
      <CheckboxField label="We already had it" hint="Before this software: no money leaves an account" checked={f.owned} onChange={(e) => set({ owned: e.target.checked })} />
      {f.owned ? <TextField label="Depreciated before (BDT)" {...NUMBER} inputMode="decimal" value={f.openingDepreciation} onChange={(e) => set({ openingDepreciation: e.target.value })} /> : <MoneyFields direction="out" lookups={lookups} value={f} amount={f.cost} onChange={set} />}
      <TextField label="Notes" value={f.notes} onChange={(e) => set({ notes: e.target.value })} />
    </FormDialog>
  );
}

function DepreciationDialog({ onClose }: { onClose: Close }) {
  const [month, setMonth] = useState(lastMonth());
  return (
    <FormDialog title="Post depreciation" description="For all assets, up to the end of this month. Months that are already posted are left as they are." button="Post" onSave={() => post("/api/finance/assets/depreciation", { month })} onClose={onClose}>
      <TextField label="Up to month" type="month" required max={lastMonth()} value={month} onChange={(e) => setMonth(e.target.value)} />
    </FormDialog>
  );
}

function SellDialog({ asset, onClose }: { asset: Asset; onClose: Close }) {
  const lookups = useLookups();
  const [f, setF] = useState({ date: todayIso(), soldFor: "", method: "BANK", accountId: "" });
  return (
    <FormDialog title={`Sell or scrap ${asset.name}`} description="The months before are depreciated first. The difference to what it is still worth is a loss or gain." button="Save" onSave={() => post(`/api/finance/assets/${asset.id}/dispose`, { ...f, soldFor: f.soldFor || 0, accountId: f.accountId || usualAccount(lookups, f.method) })} onClose={onClose}>
      <TextField label="Date" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
      <TextField label="Sold for (BDT)" {...NUMBER} inputMode="decimal" value={f.soldFor} onChange={(e) => setF({ ...f, soldFor: e.target.value })} hint="Leave empty when it is scrapped" />
      {Number(f.soldFor) > 0 && <MoneyFields direction="in" lookups={lookups} value={f} amount={f.soldFor} onChange={(v) => setF({ ...f, ...v })} />}
    </FormDialog>
  );
}
