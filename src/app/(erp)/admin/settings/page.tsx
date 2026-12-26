"use client";

import { useState } from "react";
import { Loaded, Panel, put, useAction, useApi } from "@/components/erp/kit";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { RequiredNote, SelectField, TextAreaField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { useSaveShortcut } from "@/hooks/use-save-shortcut";
import { formComplete, NUMBER, POSITIVE } from "@/lib/form-check";

interface Settings {
  company: { name: string; address: string | null; phone: string | null; email: string | null; binNo: string | null };
  gifts: { minMarginPct: number; gmMarginPct: number | null; ownerMarginPct: number | null; quotationStages: number; poGmLimit: number; poOwnerLimit: number; defaultMarginPct: number; defaultVatPct: number; quotationValidityDays: number; poApprovalLimit: number; defaultTerms: string | null; aitPct: number };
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
  const save = () => formComplete("settings-form") && void act("save", () => put("/api/admin/settings", { company: c, gifts: g }), "Settings saved");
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
      <form id="settings-form" className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <RequiredNote />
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
            <TextField label="Default margin %" required {...NUMBER} inputMode="decimal" value={g.defaultMarginPct} onChange={(e) => setG({ ...g, defaultMarginPct: e.target.value })} hint="Used when pricing a new quotation" />
            <TextField label="Default VAT %" required {...NUMBER} inputMode="decimal" value={g.defaultVatPct} onChange={(e) => setG({ ...g, defaultVatPct: e.target.value })} />
            <TextField label="Quotation validity (days)" required {...POSITIVE} inputMode="numeric" value={g.quotationValidityDays} onChange={(e) => setG({ ...g, quotationValidityDays: e.target.value })} />
            <TextField label="Income tax customers keep back (AIT) %" required {...NUMBER} inputMode="decimal" value={g.aitPct} onChange={(e) => setG({ ...g, aitPct: e.target.value })} hint="Used to forecast what customers will really pay" />
            <TextAreaField label="Terms and conditions on quotations" hint="One condition per line; they are numbered when printed. Each quotation can still change them" value={g.defaultTerms} onChange={(e) => setG({ ...g, defaultTerms: e.target.value })} rows={8} className="lg:col-span-3" />
          </FieldGrid>
        </Panel>
        <Panel title="Approval levels">
          <p className="mb-3 max-w-3xl text-[13px] text-ink-muted">
            Each level whose limit is crossed must approve, in this order: Business Manager, General Manager, Owner. A higher level may approve for the ones below it. Only the Owner can approve a request of their own.
          </p>
          <div className="flex flex-col gap-4">
            <FieldGrid className="lg:grid-cols-3">
              <SelectField
                label="Quotation: stages for every quotation"
                hint="A low margin can add the levels below"
                value={g.quotationStages}
                options={[
                  { value: "0", label: "None, only when the margin is low" },
                  { value: "1", label: "1: Business Manager" },
                  { value: "2", label: "2: Business Manager → General Manager" },
                  { value: "3", label: "3: Business Manager → General Manager → Owner" },
                ]}
                onChange={(e) => setG({ ...g, quotationStages: e.target.value })}
              />
            </FieldGrid>
            <FieldGrid className="lg:grid-cols-3">
              <TextField label="Quotation: Business Manager below margin %" required {...NUMBER} inputMode="decimal" value={g.minMarginPct} onChange={(e) => setG({ ...g, minMarginPct: e.target.value })} hint="The minimum margin. Prices below it are marked on the quotation" />
              <TextField label="Quotation: General Manager below margin %" inputMode="decimal" value={g.gmMarginPct} onChange={(e) => setG({ ...g, gmMarginPct: e.target.value })} hint="Empty = this level is not used" />
              <TextField label="Quotation: Owner below margin %" inputMode="decimal" value={g.ownerMarginPct} onChange={(e) => setG({ ...g, ownerMarginPct: e.target.value })} hint="Empty = this level is not used" />
            </FieldGrid>
            <FieldGrid className="lg:grid-cols-3">
              <TextField label="PO: Business Manager above (BDT)" required {...NUMBER} inputMode="decimal" value={g.poApprovalLimit} onChange={(e) => setG({ ...g, poApprovalLimit: e.target.value })} hint="0 = this level is not used" />
              <TextField label="PO: General Manager above (BDT)" required {...NUMBER} inputMode="decimal" value={g.poGmLimit} onChange={(e) => setG({ ...g, poGmLimit: e.target.value })} hint="0 = this level is not used" />
              <TextField label="PO: Owner above (BDT)" required {...NUMBER} inputMode="decimal" value={g.poOwnerLimit} onChange={(e) => setG({ ...g, poOwnerLimit: e.target.value })} hint="0 = this level is not used" />
            </FieldGrid>
          </div>
        </Panel>
      </form>
    </PageContainer>
  );
}
