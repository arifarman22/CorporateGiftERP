"use client";

import { useState } from "react";
import { Loaded, Panel, put, useAction, useApi } from "@/components/erp/kit";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { TextAreaField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { useSaveShortcut } from "@/hooks/use-save-shortcut";

interface Settings {
  company: { name: string; address: string | null; phone: string | null; email: string | null; binNo: string | null };
  gifts: { minMarginPct: number; defaultMarginPct: number; defaultVatPct: number; quotationValidityDays: number; poApprovalLimit: number; defaultTerms: string | null };
}

export default function SettingsPage() {
  const state = useApi<Settings>("/api/settings", { live: false });
  return <Loaded state={state}>{(s) => <SettingsForm initial={s} />}</Loaded>;
}

function SettingsForm({ initial }: { initial: Settings }) {
  const { pending, act } = useAction();
  const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  const [c, setC] = useState({ name: initial.company.name, address: s(initial.company.address), phone: s(initial.company.phone), email: s(initial.company.email), binNo: s(initial.company.binNo) });
  const [g, setG] = useState(Object.fromEntries(Object.entries(initial.gifts).map(([k, v]) => [k, s(v)])) as Record<keyof Settings["gifts"], string>);
  const save = () => void act("save", () => put("/api/admin/settings", { company: c, gifts: g }), "Settings saved");
  useSaveShortcut(save);
  return (
    <PageContainer>
      <PageHead
        title="Settings"
        actions={
          <Button variant="primary" loading={pending === "save"} onClick={save}>
            Save
          </Button>
        }
      />
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Panel title="Company (printed on quotations, challans, invoices and POs)">
          <FieldGrid className="lg:grid-cols-3">
            <TextField label="Company name" required value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} />
            <TextField label="Phone" value={c.phone} onChange={(e) => setC({ ...c, phone: e.target.value })} />
            <TextField label="Email" type="email" value={c.email} onChange={(e) => setC({ ...c, email: e.target.value })} />
            <TextField label="BIN (VAT registration)" value={c.binNo} onChange={(e) => setC({ ...c, binNo: e.target.value })} />
            <TextAreaField label="Address" value={c.address} onChange={(e) => setC({ ...c, address: e.target.value })} rows={2} className="lg:col-span-2" />
          </FieldGrid>
        </Panel>
        <Panel title="Corporate Gifts rules">
          <FieldGrid className="lg:grid-cols-3">
            <TextField label="Minimum margin %" inputMode="decimal" value={g.minMarginPct} onChange={(e) => setG({ ...g, minMarginPct: e.target.value })} hint="Quotations with any line below this need owner / GM approval" />
            <TextField label="Default margin %" inputMode="decimal" value={g.defaultMarginPct} onChange={(e) => setG({ ...g, defaultMarginPct: e.target.value })} hint="Used when pricing a new quotation" />
            <TextField label="Default VAT %" inputMode="decimal" value={g.defaultVatPct} onChange={(e) => setG({ ...g, defaultVatPct: e.target.value })} />
            <TextField label="Quotation validity (days)" inputMode="numeric" value={g.quotationValidityDays} onChange={(e) => setG({ ...g, quotationValidityDays: e.target.value })} />
            <TextField label="PO approval limit (BDT)" inputMode="decimal" value={g.poApprovalLimit} onChange={(e) => setG({ ...g, poApprovalLimit: e.target.value })} hint="POs above this wait for approval. 0 = no approval" />
            <TextAreaField label="Default quotation terms" value={g.defaultTerms} onChange={(e) => setG({ ...g, defaultTerms: e.target.value })} rows={3} className="lg:col-span-3" />
          </FieldGrid>
        </Panel>
      </form>
    </PageContainer>
  );
}
