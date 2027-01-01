"use client";

import { useState } from "react";
import { rowsOf, StageEditor, stagesOf } from "@/components/admin/stage-editor";
import { TwoFactorPanel } from "@/components/admin/two-factor-panel";
import { Loaded, Panel, put, useAction, useApi } from "@/components/erp/kit";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { CheckboxField, RequiredNote, SelectField, TextAreaField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { useSaveShortcut } from "@/hooks/use-save-shortcut";
import { useSession } from "@/lib/auth/session";
import type { ApprovalStage } from "@/lib/approval-levels";
import { formComplete, NUMBER, POSITIVE } from "@/lib/form-check";
import { PRICING_METHODS } from "@/lib/pricing-methods";

interface Settings {
  company: { name: string; address: string | null; registeredAddress: string | null; phone: string | null; email: string | null; binNo: string | null };
  gifts: { minMarginPct: number; defaultPricingMethod: string; defaultMarginPct: number; defaultVatPct: number; quotationValidityDays: number; defaultTerms: string | null; aitPct: number; quotationApproval: ApprovalStage[]; poApproval: ApprovalStage[]; paymentApproval: ApprovalStage[]; autoPurchase: boolean; autoInvoice: boolean };
}

export default function SettingsPage() {
  const state = useApi<Settings>("/api/settings", { live: false });
  return <Loaded state={state}>{(s) => <SettingsForm initial={s} />}</Loaded>;
}

function SettingsForm({ initial }: { initial: Settings }) {
  const { pending, act } = useAction();
  const { user } = useSession();
  const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  const [c, setC] = useState({ name: initial.company.name, address: s(initial.company.address), registeredAddress: s(initial.company.registeredAddress), phone: s(initial.company.phone), email: s(initial.company.email), binNo: s(initial.company.binNo) });
  const { quotationApproval, poApproval, paymentApproval, autoPurchase, autoInvoice, ...rules } = initial.gifts;
  const [g, setG] = useState(Object.fromEntries(Object.entries(rules).map(([k, v]) => [k, s(v)])) as Record<keyof typeof rules, string>);
  const [quotationStages, setQuotationStages] = useState(() => rowsOf(quotationApproval));
  const [poStages, setPoStages] = useState(() => rowsOf(poApproval));
  const [paymentStages, setPaymentStages] = useState(() => rowsOf(paymentApproval));
  const [auto, setAuto] = useState({ autoPurchase, autoInvoice });
  const save = () => formComplete("settings-form") && void act("save", () => put("/api/admin/settings", { company: c, gifts: { ...g, ...auto, quotationApproval: stagesOf(quotationStages), poApproval: stagesOf(poStages), paymentApproval: stagesOf(paymentStages) } }), "Settings saved");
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
        <Panel title="Main company (the others are under CRM & Masters › Our Companies)">
          <FieldGrid className="lg:grid-cols-3">
            <TextField label="Company name" required value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} />
            <TextField label="Phone" value={c.phone} onChange={(e) => setC({ ...c, phone: e.target.value })} />
            <TextField label="Email" type="email" value={c.email} onChange={(e) => setC({ ...c, email: e.target.value })} />
            <TextField label="BIN (VAT registration)" value={c.binNo} onChange={(e) => setC({ ...c, binNo: e.target.value })} />
            <TextAreaField label="Address" value={c.address} onChange={(e) => setC({ ...c, address: e.target.value })} rows={3} />
            <TextAreaField label="Registered address" hint="Bottom right of the quotation" value={c.registeredAddress} onChange={(e) => setC({ ...c, registeredAddress: e.target.value })} rows={3} />
          </FieldGrid>
        </Panel>
        <Panel title="Corporate Gifts rules">
          <FieldGrid className="lg:grid-cols-3">
            <SelectField label="Pricing method" required value={g.defaultPricingMethod} options={PRICING_METHODS} onChange={(e) => setG({ ...g, defaultPricingMethod: e.target.value })} hint="First choice on a new quotation" />
            <TextField label="Default profit %" required {...NUMBER} inputMode="decimal" value={g.defaultMarginPct} onChange={(e) => setG({ ...g, defaultMarginPct: e.target.value })} hint="Filled in on a new quotation; it can be changed there" />
            <TextField label="Minimum margin %" required {...NUMBER} inputMode="decimal" value={g.minMarginPct} onChange={(e) => setG({ ...g, minMarginPct: e.target.value })} hint="Prices below it are marked on the quotation" />
            <TextField label="Default VAT %" required {...NUMBER} inputMode="decimal" value={g.defaultVatPct} onChange={(e) => setG({ ...g, defaultVatPct: e.target.value })} />
            <TextField label="Quotation validity (days)" required {...POSITIVE} inputMode="numeric" value={g.quotationValidityDays} onChange={(e) => setG({ ...g, quotationValidityDays: e.target.value })} />
            <TextField label="Income tax customers keep back (AIT) %" required {...NUMBER} inputMode="decimal" value={g.aitPct} onChange={(e) => setG({ ...g, aitPct: e.target.value })} hint="Used to forecast what customers will really pay" />
            <TextAreaField label="Terms and conditions on quotations" hint="One condition per line; they are numbered when printed. {days} becomes the days the price is valid, {company} the name of our company on the quotation. Each quotation can still change them" value={g.defaultTerms} onChange={(e) => setG({ ...g, defaultTerms: e.target.value })} rows={8} className="lg:col-span-3" />
          </FieldGrid>
        </Panel>
        <Panel title="Automatic documents">
          <div className="flex flex-col gap-3">
            <CheckboxField label="Make the purchase orders when an order is released" hint="One per supplier chosen in the RFQ, for what is not in stock. Purchasing checks and releases them before the approval stages." checked={auto.autoPurchase} onChange={(e) => setAuto({ ...auto, autoPurchase: e.target.checked })} />
            <CheckboxField label="Make the invoice with every delivery challan" hint="For the delivered pieces, with the VAT and discount of the order. Advances are used on it at once." checked={auto.autoInvoice} onChange={(e) => setAuto({ ...auto, autoInvoice: e.target.checked })} />
          </div>
        </Panel>
        <Panel title="Quotation approval stages" flush>
          <StageEditor kind="quotation" rows={quotationStages} onChange={setQuotationStages} />
        </Panel>
        <Panel title="Purchase order approval stages" flush>
          <p className="border-b border-line px-4 py-2.5 text-[13px] text-ink-muted">First whoever gives the purchase order releases it. Then these stages sign it:</p>
          <StageEditor kind="purchase" rows={poStages} onChange={setPoStages} />
        </Panel>
        <Panel title="Approval of changed payments and receipts" flush>
          <StageEditor kind="payment" rows={paymentStages} onChange={setPaymentStages} />
        </Panel>
        <p className="max-w-3xl text-[13px] text-ink-muted">
          Stages are signed from top to bottom. The Owner can sign any stage, a higher manager can also sign for a lower one, and a stage of a person is only for that person. Someone who can also sign the next stages signs them in the same step. Only the Owner can approve a request of their own. Documents already waiting keep the stages they were sent with.
        </p>
      </form>
      {user?.role === "OWNER" && <TwoFactorPanel />}
    </PageContainer>
  );
}
