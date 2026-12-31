"use client";

import { Check, Pencil, X } from "lucide-react";
import { useState } from "react";
import { ApprovalSteps } from "@/components/approvals/approval-steps";
import { date, humanize, LineTable, money, Panel, post, put, Status, Td, useAction, useApi } from "@/components/erp/kit";
import { useLookups, usualAccount } from "@/components/erp/lookups";
import { MoneyFields } from "@/components/erp/money-fields";
import { ReasonDialog } from "@/components/erp/reason-dialog";
import { ExtraPaymentDialog, useExtraPayment } from "@/components/purchase/payment-dialog";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { TextAreaField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { approvalBlock, type ApprovalView } from "@/lib/approval-levels";
import { useSession } from "@/lib/auth/session";
import { NUMBER, POSITIVE } from "@/lib/form-check";
import { round2 } from "@/lib/money";
import { formatDateTime } from "@/lib/format";
import { toDateInput } from "@/lib/validation";

interface Values {
  date: string;
  amount: number;
  vatKept?: number;
  aitKept?: number;
  method: string;
  account: string;
  reference: string | null;
  notes: string | null;
}
interface Change {
  id: string;
  before: Values;
  after: Values;
  reason: string;
  status: string;
  requestedName: string;
  createdAt: string;
}
interface Payment {
  id: string;
  no: string;
  date: string;
  amount: number;
  /** Receipts only: the part of the amount the customer kept back. */
  vatKept?: number;
  aitKept?: number;
  method: string;
  reference: string | null;
  notes: string | null;
  account: { id: string; name: string } | null;
}

const FIELDS: [keyof Values, string, (v: Values) => string][] = [
  ["date", "Date", (v) => date(v.date)],
  ["amount", "Amount", (v) => money(v.amount)],
  ["vatKept", "VAT kept back", (v) => money(v.vatKept ?? 0)],
  ["aitKept", "AIT kept back", (v) => money(v.aitKept ?? 0)],
  ["method", "Method", (v) => humanize(v.method)],
  ["account", "Account", (v) => v.account],
  ["reference", "Reference", (v) => v.reference || "—"],
  ["notes", "Notes", (v) => v.notes || "—"],
];

/** Correct a saved payment or receipt: the change waits for approval, then the books follow. */
export function usePaymentChange(kind: "payment" | "receipt", payment: Payment, reload: () => void) {
  const path = `/api/finance/payment-changes/${kind}/${payment.id}`;
  const state = useApi<{ changes: Change[]; approval: ApprovalView | null }>(path);
  const { can, user } = useSession();
  const { pending, act } = useAction();
  const [dialog, setDialog] = useState<null | "edit" | "reject">(null);
  const approval = state.data?.approval ?? null;
  const block = approval && user ? approvalBlock(approval, user) : null;
  const refresh = () => {
    state.reload();
    reload();
  };
  const decide = (body: { approve: boolean; reason?: string }, message: string) => act("decide", () => put(path, body), message).then(refresh);

  const actions = (
    <>
      {approval && !block && (
        <>
          <Button onClick={() => setDialog("reject")}>
            <X aria-hidden="true" className="size-3.5" />
            Reject change
          </Button>
          <Button variant="primary" loading={pending === "decide"} onClick={() => void decide({ approve: true }, "Change approved")}>
            <Check aria-hidden="true" className="size-3.5" />
            Approve change
          </Button>
        </>
      )}
      {state.data && !approval && can("finance:edit") && (
        <Button onClick={() => setDialog("edit")}>
          <Pencil aria-hidden="true" className="size-3.5" />
          Edit {kind}
        </Button>
      )}
      {dialog === "edit" && <EditDialog path={path} kind={kind} payment={payment} onClose={(saved) => { setDialog(null); if (saved) refresh(); }} />}
      {dialog === "reject" && <ReasonDialog title="Reject the change" confirm="Reject" onClose={(reason) => { setDialog(null); if (reason) void decide({ approve: false, reason }, "Change rejected"); }} />}
    </>
  );

  const panel = state.data && state.data.changes.length > 0 && (
    <Panel title="Changes" flush>
      {approval && (
        <div className="flex flex-col gap-2 border-b border-line p-3 text-[13px]">
          <span className="font-medium text-ink">{block ?? "This change is waiting for your approval."} The old values count until then.</span>
          <ApprovalSteps approval={approval} />
        </div>
      )}
      <LineTable head={["Requested", "What changes", "Reason", "Status"]}>
        {state.data.changes.map((c) => (
          <tr key={c.id}>
            <Td className="whitespace-nowrap">
              {c.requestedName}
              <span className="block text-xs text-ink-faint">{formatDateTime(c.createdAt)}</span>
            </Td>
            <Td>
              {FIELDS.filter(([key]) => c.before[key] !== c.after[key]).map(([key, label, text]) => (
                <span key={key} className="block">
                  {label}: <span className="text-ink-faint line-through">{text(c.before)}</span> → <span className="font-semibold">{text(c.after)}</span>
                </span>
              ))}
            </Td>
            <Td className="text-ink-muted">{c.reason}</Td>
            <Td><Status status={c.status === "PENDING" ? "PENDING_APPROVAL" : c.status} /></Td>
          </tr>
        ))}
      </LineTable>
    </Panel>
  );
  return { actions, panel };
}

function EditDialog({ path, kind, payment, onClose }: { path: string; kind: "payment" | "receipt"; payment: Payment; onClose: (saved: boolean) => void }) {
  const lookups = useLookups();
  const { pending, act } = useAction();
  const extra = useExtraPayment();
  /** The money itself; the whole amount also has the tax kept back. */
  const moneyIn = round2(payment.amount - (payment.vatKept ?? 0) - (payment.aitKept ?? 0));
  const [f, setF] = useState({ date: toDateInput(payment.date), amount: String(moneyIn), vatKept: String(payment.vatKept ?? 0), aitKept: String(payment.aitKept ?? 0), method: payment.method, accountId: payment.account?.id ?? "", reference: payment.reference ?? "", notes: payment.notes ?? "", reason: "" });
  async function save(confirmExtra = false) {
    const body = { ...f, amount: kind === "receipt" ? round2(Number(f.amount || 0) + Number(f.vatKept || 0) + Number(f.aitKept || 0)) : f.amount, vatKept: f.vatKept || 0, aitKept: f.aitKept || 0, accountId: f.accountId || usualAccount(lookups, f.method), confirmExtra };
    const saved = await act("save", () => extra.guard(() => post<{ status: string }>(path, body)));
    if (!saved) return;
    extra.close();
    await act("save", async () => undefined, saved.status === "PENDING" ? "Sent for approval" : "Change saved");
    onClose(true);
  }
  return (
    <>
      <Dialog
        open
        size="lg"
        title={`Edit ${payment.no}`}
        description={`The change is sent for approval. Until then the old ${kind} counts.${kind === "receipt" ? " A smaller amount frees the invoices paid last; a larger one is held as an advance." : ""}`}
        onClose={() => onClose(false)}
        onSubmit={() => void save()}
        footer={
          <>
            <Button onClick={() => onClose(false)}>Cancel</Button>
            <Button type="submit" variant="primary" loading={pending === "save"}>
              Send for approval
            </Button>
          </>
        }
      >
        <FieldGrid>
          <TextField label="Date" type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          <TextField label={kind === "receipt" ? "Money received (BDT)" : "Amount (BDT)"} required {...(kind === "receipt" ? NUMBER : POSITIVE)} inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
          {kind === "receipt" && (
            <>
              <TextField label="VAT kept back" {...NUMBER} inputMode="decimal" value={f.vatKept} onChange={(e) => setF({ ...f, vatKept: e.target.value })} />
              <TextField label="AIT kept back" {...NUMBER} inputMode="decimal" value={f.aitKept} onChange={(e) => setF({ ...f, aitKept: e.target.value })} />
            </>
          )}
          <MoneyFields direction={kind === "payment" ? "out" : "in"} lookups={lookups} value={f} amount={f.amount} earlier={payment.account ? { accountId: payment.account.id, amount: moneyIn } : undefined} onChange={(v) => setF({ ...f, ...v })} />
          <TextField label="Reference" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />
          <TextField label="Notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
          <TextAreaField label="Why is it changed?" required value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} rows={2} className="md:col-span-2" />
        </FieldGrid>
      </Dialog>
      <ExtraPaymentDialog message={extra.message} busy={pending === "save"} onConfirm={() => void save(true)} onClose={extra.close} />
    </>
  );
}
