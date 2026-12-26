"use client";

import { useState } from "react";
import { rowsOf, StageEditor, stagesOf } from "@/components/admin/stage-editor";
import { Loaded, Panel, put, useAction, useApi } from "@/components/erp/kit";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { RequiredNote, TextAreaField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { useSaveShortcut } from "@/hooks/use-save-shortcut";
import type { ApprovalStage } from "@/lib/approval-levels";
import { formComplete, NUMBER, POSITIVE } from "@/lib/form-check";

interface Settings {
  company: { name: string; address: string | null; phone: string | null; email: string | null; binNo: string | null };
  gifts: { minMarginPct: number; defaultMarginPct: number; defaultVatPct: number; quotationValidityDays: number; defaultTerms: string | null; aitPct: number; quotationApproval: ApprovalStage[]; poApproval: ApprovalStage[] };
}

export default function SettingsPage() {
  const state = useApi<Settings>("/api/settings", { live: false });
  return <Loaded state={state}>{(s) => <SettingsForm initial={s} />}</Loaded>;
}

function SettingsForm({ initial }: { initial: Settings }) {
  const { pending, act } = useAction();
  const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  const [c, setC] = useState({ name: initial.company.name, address: s(initial.company.address), phone: s(initial.company.phone), email: s(initial.company.email), binNo: s(initial.company.binNo) });
  const { quotationApproval, poApproval, ...rules } = initial.gifts;
  const [g, setG] = useState(Object.fromEntries(Object.entries(rules).map(([k, v]) => [k, s(v)])) as Record<keyof typeof rules, string>);
  const [quotationStages, setQuotationStages] = useState(() => rowsOf(quotationApproval));
  const [poStages, setPoStages] = useState(() => rowsOf(poApproval));
  const save = () => formComplete("settings-form") && void act("save", () => put("/api/admin/settings", { company: c, gifts: { ...g, quotationApproval: stagesOf(quotationStages), poApproval: stagesOf(poStages) } }), "Settings saved");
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
            <TextField label="Minimum margin %" required {...NUMBER} inputMode="decimal" value={g.minMarginPct} onChange={(e) => setG({ ...g, minMarginPct: e.target.value })} hint="Prices below it are marked on the quotation" />
            <TextField label="Default VAT %" required {...NUMBER} inputMode="decimal" value={g.defaultVatPct} onChange={(e) => setG({ ...g, defaultVatPct: e.target.value })} />
            <TextField label="Quotation validity (days)" required {...POSITIVE} inputMode="numeric" value={g.quotationValidityDays} onChange={(e) => setG({ ...g, quotationValidityDays: e.target.value })} />
            <TextField label="Income tax customers keep back (AIT) %" required {...NUMBER} inputMode="decimal" value={g.aitPct} onChange={(e) => setG({ ...g, aitPct: e.target.value })} hint="Used to forecast what customers will really pay" />
            <TextAreaField label="Terms and conditions on quotations" hint="One condition per line; they are numbered when printed. Each quotation can still change them" value={g.defaultTerms} onChange={(e) => setG({ ...g, defaultTerms: e.target.value })} rows={8} className="lg:col-span-3" />
          </FieldGrid>
        </Panel>
        <Panel title="Quotation approval stages" flush>
          <StageEditor kind="quotation" rows={quotationStages} onChange={setQuotationStages} />
        </Panel>
        <Panel title="Purchase order approval stages" flush>
          <StageEditor kind="purchase" rows={poStages} onChange={setPoStages} />
        </Panel>
        <p className="max-w-3xl text-[13px] text-ink-muted">
          Stages are signed from top to bottom. The Owner can sign any stage, a higher manager can also sign for a lower one, and a stage of a person is only for that person. Someone who can also sign the next stages signs them in the same step. Only the Owner can approve a request of their own. Documents already waiting keep the stages they were sent with.
        </p>
      </form>
    </PageContainer>
  );
}
