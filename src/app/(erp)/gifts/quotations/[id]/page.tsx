"use client";

import { AlertTriangle, Check, CopyPlus, Printer, Send, ShoppingCart, ThumbsDown, X } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { ApprovalSteps } from "@/components/approvals/approval-steps";
import { ProductPhoto } from "@/components/erp/product-photo";
import { uploadFiles } from "@/components/erp/proof-files";
import { ReasonDialog } from "@/components/erp/reason-dialog";
import { Activities, Attachments } from "@/components/erp/record-extras";
import { date, Facts, LineTable, Loaded, money, Panel, pct, post, put, qty, Status, Td, useAction, useApi } from "@/components/erp/kit";
import { QuotationPrint } from "@/components/gifts/quotation-print";
import { Journey } from "@/components/gifts/journey";
import type { PrintCompany } from "@/components/erp/print-doc";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { CheckboxField, SelectField, TextAreaField, TextField } from "@/components/ui/form-field";
import { FieldGrid } from "@/components/ui/section";
import { approvalBlock, type ApprovalView, quotationStagesFor, stageLabel, type StageView } from "@/lib/approval-levels";
import { useSession } from "@/lib/auth/session";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/format";
import { lowMarginCount, marginOf, markupOf, priceForMargin, priceForMarkup } from "@/lib/money";
import { toDateInput, todayIso } from "@/lib/validation";
import { formComplete, NUMBER } from "@/lib/form-check";

interface Item {
  id: string;
  lineNo: number;
  description: string;
  /** Size, colour, material, printing: printed beside the picture. */
  details: string | null;
  imageUrl: string | null;
  /** The picture of the line, else of its product. */
  photo: string | null;
  qty: number;
  unitCost: number;
  sampleCost: number;
  unitPrice: number;
  marginPct: number;
  markupPct: number;
}
interface Quotation {
  id: string;
  no: string;
  revision: number;
  date: string;
  validUntil: string | null;
  status: string;
  pricingMethod: "MARGIN" | "MARKUP";
  discount: number;
  vatPct: number;
  aitPct: number;
  /** The PDF shows the prices with VAT. */
  showVat: boolean;
  terms: string | null;
  paymentTerms: string | null;
  notes: string | null;
  customer: { id: string; name: string; billingAddress: string | null; contactPerson: string | null; phone: string | null; email: string | null; binNo: string | null; deliveryAddress: string | null; paymentTerms: string | null; creditDays: number };
  company: PrintCompany & { name: string };
  inquiry: { id: string; no: string; contactPerson: string | null; occasion: string | null };
  items: Item[];
  order: { id: string; no: string; customerPoNo: string | null } | null;
  totals: { subtotal: number; discount: number; net: number; vat: number; total: number; ait: number; receivable: number; cost: number; profit: number; marginPct: number; markupPct: number };
  revisions: { id: string; revision: number; status: string; date: string }[];
  approvals: { id: string; action: string; decision: string; reason: string | null; userName: string; at: string }[];
  approval: ApprovalView | null;
  approvalStages: StageView[];
  minMarginPct: number;
  defaultMarginPct: number;
  defaultTerms: string | null;
  lowMarginLines: number;
  /** Set on a draft whose sample price is no longer that of the inquiry. */
  sampleChange: { included: number; now: number } | null;
}

/** What to do with a quotation in each status. */
const NEXT: Record<string, string> = {
  PENDING_APPROVAL: "it is approved stage by stage, in the order below.",
  APPROVED: "print it or save the PDF, give it to the customer, then choose Mark sent.",
  SENT: "wait for the customer's answer. When they agree, choose Accept → sales order.",
  REJECTED: "make a new revision with better terms, or mark the inquiry lost.",
  EXPIRED: "make a new revision with a new validity date.",
};

export default function QuotationPage() {
  const { id } = useParams<{ id: string }>();
  const state = useApi<Quotation>(`/api/gifts/quotations/${id}`);
  return <Loaded state={state}>{(q) => <QuotationView key={`${q.id}-${q.status}`} q={q} reload={state.reload} />}</Loaded>;
}

function QuotationView({ q, reload }: { q: Quotation; reload: () => void }) {
  const { can, user } = useSession();
  const router = useRouter();
  const { pending, act } = useAction();
  const draft = q.status === "DRAFT";
  const [edit, setEdit] = useState(() => ({
    date: toDateInput(q.date),
    validUntil: toDateInput(q.validUntil),
    pricingMethod: q.pricingMethod,
    discount: String(q.discount),
    vatPct: String(q.vatPct),
    aitPct: String(q.aitPct),
    terms: q.terms ?? "",
    paymentTerms: q.paymentTerms ?? "",
    notes: q.notes ?? "",
    prices: Object.fromEntries(q.items.map((i) => [i.id, String(i.unitPrice)])) as Record<string, string>,
    details: Object.fromEntries(q.items.map((i) => [i.id, i.details ?? ""])) as Record<string, string>,
    photos: Object.fromEntries(q.items.map((i) => [i.id, i.imageUrl])) as Record<string, string | null>,
    descriptions: Object.fromEntries(q.items.map((i) => [i.id, i.description])) as Record<string, string>,
  }));
  /** Saved at once, in every status: it changes the paper, not the agreed price. */
  const [showVat, setShowVat] = useState(q.showVat);
  const mayEdit = can("gifts:edit");
  async function printVat(next: boolean) {
    setShowVat(next);
    if (mayEdit && !(await act("print", () => post(`/api/gifts/quotations/${q.id}/print`, { showVat: next }), next ? "The PDF shows prices with VAT" : "The PDF shows prices without VAT"))) setShowVat(!next);
  }
  const [dialog, setDialog] = useState<null | "reject-approval" | "reject-customer" | "accept">(null);
  const set = (p: Partial<typeof edit>) => setEdit((e) => ({ ...e, ...p }));

  const priceOf = (i: Item) => (draft ? Number(edit.prices[i.id]) || 0 : i.unitPrice);
  const subtotal = q.items.reduce((t, i) => t + i.qty * priceOf(i), 0);
  const discount = draft ? Number(edit.discount) || 0 : q.discount;
  const net = subtotal - discount;
  const vat = (net * (draft ? Number(edit.vatPct) || 0 : q.vatPct)) / 100;
  const aitPct = draft ? Number(edit.aitPct) || 0 : q.aitPct;
  const ait = (net * aitPct) / 100;
  const margin = marginOf(net, q.totals.cost);
  const low = lowMarginCount(q.items.map((i) => ({ qty: i.qty, unitCost: i.unitCost, unitPrice: priceOf(i) })), discount, q.minMarginPct) > 0;

  async function save(then?: () => Promise<unknown>) {
    if (!formComplete("quotation-form")) return;
    const body = {
      date: edit.date,
      validUntil: edit.validUntil || null,
      pricingMethod: edit.pricingMethod,
      discount: edit.discount || 0,
      vatPct: edit.vatPct || 0,
      aitPct: edit.aitPct || 0,
      terms: edit.terms,
      paymentTerms: edit.paymentTerms,
      notes: edit.notes,
      items: q.items.map((i) => ({ id: i.id, unitPrice: edit.prices[i.id], description: edit.descriptions[i.id], details: edit.details[i.id], imageUrl: edit.photos[i.id] })),
    };
    const saved = await act("save", async () => {
      await put(`/api/gifts/quotations/${q.id}`, body);
      if (then) await then();
      return true;
    }, then ? undefined : "Quotation saved");
    if (saved) reload();
  }

  const levels = quotationStagesFor(q.approvalStages, q.items.map((i) => ({ ...i, unitPrice: edit.prices[i.id] })), discount);
  const block = q.approval && user ? approvalBlock(q.approval, user) : null;
  const action = (name: string, body?: unknown, message?: string) => act(name, () => post<{ id: string }>(`/api/gifts/quotations/${q.id}/${name}`, body), message);

  /** The picture is stored with the quotation and used for the line once the draft is saved. */
  async function choosePhoto(itemId: string, file: File) {
    const saved = await act(`photo-${itemId}`, () => uploadFiles("GIFT_QUOTATION", q.id, [file]), "Picture added. Save the quotation to keep it");
    if (saved) setEdit((e) => ({ ...e, photos: { ...e.photos, [itemId]: `/api/common/attachments/${saved[0].id}` } }));
  }

  /** Re-price every line at one margin or markup. */
  function applyAll(value: string) {
    const p = Number(value);
    if (!Number.isFinite(p)) return;
    set({ prices: Object.fromEntries(q.items.map((i) => [i.id, String(edit.pricingMethod === "MARGIN" ? priceForMargin(i.unitCost, p) : priceForMarkup(i.unitCost, p))])) });
  }

  return (
    <>
      <div className="print:hidden">
        <PageContainer>
          <PageHead
            title={`${q.no} rev ${q.revision}`}
            indicator={<Status status={q.status} />}
            subtitle={`${q.customer.name} · by ${q.company.name} · from ${q.inquiry.no}`}
            actions={
              <>
                <Button onClick={() => window.print()}>
                  <Printer aria-hidden="true" className="size-3.5" />
                  Print / PDF
                </Button>
                {["PENDING_APPROVAL", "APPROVED", "SENT", "REJECTED", "EXPIRED"].includes(q.status) && can("gifts:edit") && (
                  <Button loading={pending === "revise"} onClick={async () => { const r = await action("revise", undefined, "New revision created"); if (r) router.push(`/gifts/quotations/${r.id}`); }}>
                    <CopyPlus aria-hidden="true" className="size-3.5" />
                    New revision
                  </Button>
                )}
                {draft && can("gifts:edit") && (
                  <>
                    <Button loading={pending === "save"} onClick={() => void save()}>
                      Save
                    </Button>
                    <Button variant="primary" loading={pending === "submit"} onClick={() => void save(() => post(`/api/gifts/quotations/${q.id}/submit`))}>
                      <Check aria-hidden="true" className="size-3.5" />
                      {levels.length ? "Submit for approval" : "Approve"}
                    </Button>
                  </>
                )}
                {q.status === "PENDING_APPROVAL" && (q.approval ? !block : can("gifts:approve")) && (
                  <>
                    <Button onClick={() => setDialog("reject-approval")}>
                      <X aria-hidden="true" className="size-3.5" />
                      Return to draft
                    </Button>
                    <Button variant="primary" loading={pending === "decide"} onClick={() => void action("decide", { approve: true }, "Approval saved").then(reload)}>
                      <Check aria-hidden="true" className="size-3.5" />
                      Approve
                    </Button>
                  </>
                )}
                {q.status === "APPROVED" && can("gifts:edit") && (
                  <Button variant="primary" loading={pending === "send"} onClick={() => void action("send", undefined, "Marked as sent to the customer").then(reload)}>
                    <Send aria-hidden="true" className="size-3.5" />
                    Mark sent
                  </Button>
                )}
                {q.status === "SENT" && can("gifts:edit") && (
                  <Button onClick={() => setDialog("reject-customer")}>
                    <ThumbsDown aria-hidden="true" className="size-3.5" />
                    Customer rejected
                  </Button>
                )}
                {q.status === "SENT" && can("gifts:create") && (
                  <Button variant="primary" onClick={() => setDialog("accept")}>
                    <ShoppingCart aria-hidden="true" className="size-3.5" />
                    Accept → sales order
                  </Button>
                )}
              </>
            }
          />
          <div className="flex flex-col gap-4">
            {q.status !== "SUPERSEDED" && (
              <Journey
                steps={[
                  { label: "Inquiry", done: true, detail: q.inquiry.no, href: `/gifts/inquiries/${q.inquiry.id}` },
                  { label: "Approved", done: ["APPROVED", "SENT", "ACCEPTED", "REJECTED", "EXPIRED"].includes(q.status) },
                  { label: "Sent to customer", done: ["SENT", "ACCEPTED", "REJECTED", "EXPIRED"].includes(q.status) },
                  { label: "Sales order", done: !!q.order, detail: q.order?.no, href: q.order ? `/gifts/orders/${q.order.id}` : undefined },
                ]}
                next={draft ? `check the prices and terms, then choose ${levels.length ? "Submit for approval" : "Approve"}.` : NEXT[q.status]}
              />
            )}
            {q.vatPct > 0 || draft ? (
              <div className="rounded border border-line bg-surface px-3 py-2.5 shadow-xs">
                <CheckboxField label="VAT included in the PDF" checked={showVat} onChange={(e) => void printVat(e.target.checked)} hint={showVat ? `The printed prices contain ${q.vatPct}% VAT${q.vatPct ? "" : ". Set the VAT % below"}` : "The printed prices are without VAT, and the PDF says so"} />
              </div>
            ) : null}
            {q.order && (
              <p className="rounded border border-success/30 bg-success/10 px-3 py-2 text-[13px] text-success">
                Accepted. Sales order{" "}
                <Link href={`/gifts/orders/${q.order.id}`} className="font-semibold underline">
                  {q.order.no}
                </Link>
                {q.order.customerPoNo && ` · customer PO ${q.order.customerPoNo}`}
              </p>
            )}
            {low && (
              <p className="flex items-center gap-2 rounded border border-warning/30 bg-warning/10 px-3 py-2 text-[13px] text-warning">
                <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
                Some prices are below the {q.minMarginPct}% minimum margin{discount > 0 && " after the discount"}.
              </p>
            )}
            {q.sampleChange && (
              <p className="flex items-center gap-2 rounded border border-warning/30 bg-warning/10 px-3 py-2 text-[13px] text-warning">
                <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
                <span>
                  The sample price changed after this draft was made: it includes {money(q.sampleChange.included)}, the inquiry now has {money(q.sampleChange.now)}. To use the new price, create a new quotation from{" "}
                  <Link href={`/gifts/inquiries/${q.inquiry.id}`} className="font-semibold underline">
                    {q.inquiry.no}
                  </Link>
                  , or change the prices below.
                </span>
              </p>
            )}
            {draft && levels.length > 0 && (
              <p className="rounded border border-line bg-surface px-3 py-2 text-[13px] text-ink-muted">
                Approval stages: <span className="font-medium text-ink">{levels.map((r, i) => `${i + 1}. ${stageLabel(r)}`).join(" → ")}</span>
              </p>
            )}
            {q.status === "PENDING_APPROVAL" && q.approval && (
              <div className="flex flex-col gap-2 rounded border border-line bg-surface p-3 text-[13px] shadow-xs">
                <span className="font-medium text-ink">{block ?? "This is waiting for your approval."}</span>
                <ApprovalSteps approval={q.approval} />
              </div>
            )}
            {!draft && q.status !== "ACCEPTED" && q.status !== "SUPERSEDED" && (
              <p className="text-xs text-ink-faint">This revision is locked. Make a new revision to change prices or terms.</p>
            )}

            <form id="quotation-form" className="flex flex-col gap-4" onSubmit={(e) => e.preventDefault()}>
            <Panel title="Terms">
              {draft ? (
                <FieldGrid className="lg:grid-cols-4">
                  <TextField label="Date" type="date" required value={edit.date} onChange={(e) => set({ date: e.target.value })} />
                  <TextField label="Valid until" type="date" value={edit.validUntil} onChange={(e) => set({ validUntil: e.target.value })} />
                  <TextField label="Discount (BDT)" inputMode="decimal" value={edit.discount} onChange={(e) => set({ discount: e.target.value })} />
                  <TextField label="VAT %" inputMode="decimal" value={edit.vatPct} onChange={(e) => set({ vatPct: e.target.value })} />
                  <TextField label="AIT %" {...NUMBER} inputMode="decimal" value={edit.aitPct} onChange={(e) => set({ aitPct: e.target.value })} hint="Income tax the customer keeps back" />
                  <TextAreaField label="Payment terms" value={edit.paymentTerms} onChange={(e) => set({ paymentTerms: e.target.value })} rows={2} className="lg:col-span-3" />
                  <div className="flex flex-col items-start gap-2 lg:col-span-4">
                    <TextAreaField label="Terms and conditions" hint="One condition per line; they are numbered when printed. {days} becomes the number of days the price is valid, {company} the name of our company" value={edit.terms} onChange={(e) => set({ terms: e.target.value })} rows={6} className="w-full" />
                    {q.defaultTerms && edit.terms !== q.defaultTerms && (
                      <Button size="sm" onClick={() => set({ terms: q.defaultTerms! })}>
                        Use the company terms
                      </Button>
                    )}
                  </div>
                  <TextAreaField label="Internal notes" value={edit.notes} onChange={(e) => set({ notes: e.target.value })} rows={1} className="lg:col-span-4" />
                </FieldGrid>
              ) : (
                <Facts
                  items={[
                    ["Date", date(q.date)],
                    ["Valid until", q.validUntil ? date(q.validUntil) : null],
                    ["Pricing", q.pricingMethod === "MARGIN" ? "Margin on price" : "Markup on cost"],
                    ["VAT", `${q.vatPct}%`],
                    ["AIT", `${q.aitPct}%`],
                    ["Payment terms", q.paymentTerms],
                    ["Terms", q.terms && <span key="t" className="whitespace-pre-line">{q.terms}</span>],
                    ["Notes", q.notes],
                  ]}
                />
              )}
            </Panel>

            <Panel
              title="Items and pricing"
              flush
              actions={
                draft && (
                  <div className="flex items-end gap-2">
                    <SelectField
                      label="Price by"
                      value={edit.pricingMethod}
                      options={[
                        { value: "MARKUP", label: "Markup %" },
                        { value: "MARGIN", label: "Margin %" },
                      ]}
                      onChange={(e) => set({ pricingMethod: e.target.value as "MARGIN" | "MARKUP" })}
                      className="w-32"
                    />
                    <TextField label="Apply to all" inputMode="decimal" placeholder={`${q.defaultMarginPct}%`} className="w-24" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applyAll((e.target as HTMLInputElement).value); } }} onBlur={(e) => e.target.value && applyAll(e.target.value)} />
                  </div>
                )
              }
            >
              <LineTable
                head={["#", draft ? "Item *" : "Item", "Qty", "Unit cost", draft ? "Unit price *" : "Unit price", "Margin", "Markup", "Amount"]}
                foot={
                  <>
                    <FootRow label="Subtotal" value={money(subtotal)} />
                    {discount > 0 && <FootRow label="Discount" value={`− ${money(discount)}`} />}
                    {vat > 0 && <FootRow label="VAT" value={money(vat)} />}
                    <FootRow label="Total" value={money(net + vat)} strong />
                    {ait > 0 && <FootRow label={`Expected after the customer keeps back VAT ${money(vat)} and AIT ${aitPct}% ${money(ait)}`} value={money(net - ait)} muted />}
                    <FootRow label={`Estimated profit (margin ${pct(margin)} · markup ${pct(markupOf(net, q.totals.cost))})`} value={money(net - q.totals.cost)} muted />
                  </>
                }
              >
                {q.items.map((i) => {
                  const price = priceOf(i);
                  const m = marginOf(price, i.unitCost);
                  return (
                    <tr key={i.id}>
                      <Td className="text-ink-faint">{i.lineNo}</Td>
                      <Td className="min-w-72">
                        {draft ? (
                          <div className="flex gap-2">
                            <label className="flex shrink-0 cursor-pointer flex-col items-center gap-0.5 text-xs text-accent-strong hover:underline">
                              <ProductPhoto src={edit.photos[i.id] ?? i.photo} name={i.description} className="size-14" />
                              {pending === `photo-${i.id}` ? "Loading…" : "Picture"}
                              <input type="file" accept=".png,.jpg,.jpeg,.webp" className="sr-only" aria-label={`Picture of line ${i.lineNo}`} onChange={(e) => e.target.files?.[0] && void choosePhoto(i.id, e.target.files[0])} />
                            </label>
                            <div className="flex min-w-0 flex-1 flex-col gap-1">
                              <input aria-label={`Description of line ${i.lineNo}`} required className="h-9 w-full rounded border border-line-strong bg-surface px-2 text-[13px]" value={edit.descriptions[i.id]} onChange={(e) => set({ descriptions: { ...edit.descriptions, [i.id]: e.target.value } })} />
                              <textarea aria-label={`Details of line ${i.lineNo}`} rows={3} placeholder="Item details for the quotation: size, colour, material, printing…" className="w-full rounded border border-line-strong bg-surface px-2 py-1 text-[13px]" value={edit.details[i.id]} onChange={(e) => set({ details: { ...edit.details, [i.id]: e.target.value } })} />
                            </div>
                          </div>
                        ) : (
                          <div className="flex gap-2">
                            {i.photo && <ProductPhoto src={i.photo} name={i.description} className="size-14" />}
                            <div>
                              {i.description}
                              {i.details && <span className="block text-xs whitespace-pre-line text-ink-faint">{i.details}</span>}
                            </div>
                          </div>
                        )}
                      </Td>
                      <Td num>{qty(i.qty)}</Td>
                      <Td num className="text-ink-muted">{money(i.unitCost)}{i.sampleCost > 0 && <span className="block text-xs text-ink-faint">sample {money(i.sampleCost)}</span>}</Td>
                      <Td num className="w-36">
                        {draft ? (
                          <input aria-label={`Unit price of line ${i.lineNo}`} required {...NUMBER} inputMode="decimal" className="h-9 w-full rounded border border-line-strong bg-surface px-2 text-right text-[13px] tabular-nums" value={edit.prices[i.id]} onChange={(e) => set({ prices: { ...edit.prices, [i.id]: e.target.value } })} />
                        ) : (
                          money(price)
                        )}
                      </Td>
                      <Td num className={cn(m < q.minMarginPct && "font-semibold text-warning", m < 0 && "text-danger")}>{pct(m)}</Td>
                      <Td num className="text-ink-muted">{pct(markupOf(price, i.unitCost))}</Td>
                      <Td num>{money(price * i.qty)}</Td>
                    </tr>
                  );
                })}
              </LineTable>
            </Panel>
            </form>

            {(draft || q.status === "PENDING_APPROVAL") && <MarginMarkup items={q.items} priceOf={priceOf} pct={q.defaultMarginPct} />}

            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title="Revisions and approvals">
                <ul className="mb-3 flex flex-wrap gap-2">
                  {q.revisions.map((r) => (
                    <li key={r.id}>
                      <Link href={`/gifts/quotations/${r.id}`} aria-current={r.id === q.id ? "page" : undefined} className={cn("inline-flex min-h-7 items-center gap-1.5 rounded border px-2 text-xs", r.id === q.id ? "border-accent-line bg-accent-soft font-semibold" : "border-line hover:bg-control")}>
                        Rev {r.revision} <Status status={r.status} />
                      </Link>
                    </li>
                  ))}
                </ul>
                {q.approvals.length === 0 ? (
                  <p className="text-[13px] text-ink-faint">No approval decisions yet.</p>
                ) : (
                  <ol className="flex flex-col gap-1.5 text-[13px]">
                    {q.approvals.map((a) => (
                      <li key={a.id}>
                        <span className="font-medium">{a.userName}</span> {a.decision.toLowerCase()} ({a.action.toLowerCase().replace(/_/g, " ")}) · <span className="text-ink-faint">{formatDateTime(a.at)}</span>
                        {a.reason && <span className="block text-ink-muted">“{a.reason}”</span>}
                      </li>
                    ))}
                  </ol>
                )}
              </Panel>
              <Attachments entityType="GIFT_QUOTATION" entityId={q.id} />
            </div>
            <Activities entityType="GIFT_QUOTATION" entityId={q.id} />
          </div>
        </PageContainer>
      </div>

      <QuotationPrint q={q} showVat={showVat} />

      {dialog === "reject-approval" && (
        <ReasonDialog title="Return to draft" label="What should change?" confirm="Return to draft" onClose={async (reason) => { setDialog(null); if (reason) { await action("decide", { approve: false, reason }, "Returned to draft"); reload(); } }} />
      )}
      {dialog === "reject-customer" && (
        <ReasonDialog title="Customer rejected the quotation" label="Reason given by the customer" optional onClose={async (reason) => { setDialog(null); if (reason !== undefined) { await action("reject", { reason }, "Marked rejected"); reload(); } }} />
      )}
      {dialog === "accept" && <AcceptDialog q={q} onClose={(orderId) => { setDialog(null); if (orderId) router.push(`/gifts/orders/${orderId}`); }} />}
    </>
  );
}

/** The same percentage as margin (of the price) and as markup (on the cost), before the prices are approved. */
function MarginMarkup({ items, priceOf, pct: initial }: { items: Item[]; priceOf: (i: Item) => number; pct: number }) {
  const [value, setValue] = useState(String(initial));
  const p = Math.min(99, Math.max(0, Number(value) || 0));
  const rows = items.map((i) => ({ item: i, margin: priceForMargin(i.unitCost, p), markup: priceForMarkup(i.unitCost, p) }));
  const total = (of: (r: (typeof rows)[number]) => number) => rows.reduce((t, r) => t + of(r) * r.item.qty, 0);
  return (
    <Panel title="Margin and markup price compared" flush actions={<TextField label="Compare at %" inputMode="decimal" className="w-28" value={value} onChange={(e) => setValue(e.target.value)} />}>
      <LineTable
        head={["Item", "Unit cost", `Price at ${p}% margin`, `Price at ${p}% markup`, "Difference", "Quoted price"]}
        foot={
          <tr>
            <Td>Total for all quantities</Td>
            <Td num>{money(total((r) => r.item.unitCost))}</Td>
            <Td num>{money(total((r) => r.margin))}</Td>
            <Td num>{money(total((r) => r.markup))}</Td>
            <Td num>{money(total((r) => r.margin - r.markup))}</Td>
            <Td num>{money(total((r) => priceOf(r.item)))}</Td>
          </tr>
        }
      >
        {rows.map(({ item, margin, markup }) => (
          <tr key={item.id}>
            <Td className="min-w-40">{item.description}</Td>
            <Td num className="text-ink-muted">{money(item.unitCost)}</Td>
            <Td num>{money(margin)}</Td>
            <Td num>{money(markup)}</Td>
            <Td num>{money(margin - markup)}</Td>
            <Td num className="font-semibold">{money(priceOf(item))}</Td>
          </tr>
        ))}
      </LineTable>
      <p className="px-4 py-2.5 text-xs text-ink-faint">Margin is profit as a share of the selling price; markup is profit as a share of the cost. The same percentage gives a higher price as margin.</p>
    </Panel>
  );
}

function FootRow({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return (
    <tr className={cn(muted && "font-normal text-ink-muted", strong && "text-base")}>
      <td colSpan={7} className="px-3 py-1.5 text-right">
        {label}
      </td>
      <td className="px-3 py-1.5 text-right whitespace-nowrap tabular-nums">{value}</td>
    </tr>
  );
}

function AcceptDialog({ q, onClose }: { q: Quotation; onClose: (orderId?: string) => void }) {
  const { pending, act } = useAction();
  const [f, setF] = useState({ customerPoNo: "", customerPoDate: todayIso(), deliveryDate: "", billSubmissionDate: "", creditDays: String(q.customer.creditDays), deliveryAddress: q.customer.deliveryAddress ?? q.customer.billingAddress ?? "" });
  const [lines, setLines] = useState(() => Object.fromEntries(q.items.map((i) => [i.id, { qty: String(i.qty), unitPrice: String(i.unitPrice) }])));
  const setLine = (id: string, p: Partial<{ qty: string; unitPrice: string }>) => setLines((l) => ({ ...l, [id]: { ...l[id], ...p } }));
  const amountOf = (id: string) => (Number(lines[id].qty) || 0) * (Number(lines[id].unitPrice) || 0);
  const net = q.items.reduce((t, i) => t + amountOf(i.id), 0) - q.discount;
  const differs = q.items.some((i) => Number(lines[i.id].qty) !== i.qty || Number(lines[i.id].unitPrice) !== i.unitPrice);
  const cell = "h-9 w-28 rounded border border-line-strong bg-surface px-2 text-right text-[13px] tabular-nums";
  return (
    <Dialog
      open
      size="xl"
      title="Customer accepted"
      description={`Creates the sales order from ${q.no} rev ${q.revision}. The quotation and inquiry are closed as accepted / won.`}
      onClose={() => onClose()}
      onSubmit={async (e) => {
        e.preventDefault();
        const order = await act("accept", () => post<{ id: string }>(`/api/gifts/quotations/${q.id}/accept`, { ...f, creditDays: f.creditDays === "" ? null : f.creditDays, items: q.items.map((i) => ({ id: i.id, ...lines[i.id] })) }), "Sales order created");
        if (order) onClose(order.id);
      }}
      footer={
        <>
          <Button onClick={() => onClose()}>Cancel</Button>
          <Button type="submit" variant="primary" loading={pending === "accept"}>
            Create sales order
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
      <FieldGrid className="lg:grid-cols-3">
        <TextField label="Customer PO / work order no." value={f.customerPoNo} onChange={(e) => setF({ ...f, customerPoNo: e.target.value })} />
        <TextField label="Customer PO date" type="date" value={f.customerPoDate} onChange={(e) => setF({ ...f, customerPoDate: e.target.value })} />
        <TextField label="Delivery date" type="date" min={todayIso()} value={f.deliveryDate} onChange={(e) => setF({ ...f, deliveryDate: e.target.value })} />
        <TextField label="Bill submission date" type="date" value={f.billSubmissionDate} onChange={(e) => setF({ ...f, billSubmissionDate: e.target.value })} />
        <TextField label="Credit days" inputMode="numeric" value={f.creditDays} onChange={(e) => setF({ ...f, creditDays: e.target.value })} hint="Payment is due this many days after the invoice" />
        <TextAreaField label="Delivery address" value={f.deliveryAddress} onChange={(e) => setF({ ...f, deliveryAddress: e.target.value })} rows={1} />
      </FieldGrid>
      <LineTable
        head={["#", "Item", "Quoted", "PO quantity *", "PO unit price *", "Amount"]}
        foot={
          <tr>
            <Td colSpan={5} className="text-right">
              {q.discount > 0 && `After discount ${money(q.discount)} · `}VAT {q.vatPct}% · Order total
            </Td>
            <Td num>{money(net + (net * q.vatPct) / 100)}</Td>
          </tr>
        }
      >
        {q.items.map((i) => (
          <tr key={i.id}>
            <Td className="text-ink-faint">{i.lineNo}</Td>
            <Td>{i.description}</Td>
            <Td num className="text-ink-muted">{qty(i.qty)} × {money(i.unitPrice)}</Td>
            <Td>
              <input aria-label={`PO quantity of ${i.description}`} required {...NUMBER} inputMode="decimal" className={cell} value={lines[i.id].qty} onChange={(e) => setLine(i.id, { qty: e.target.value })} />
            </Td>
            <Td>
              <input aria-label={`PO unit price of ${i.description}`} required {...NUMBER} inputMode="decimal" className={cell} value={lines[i.id].unitPrice} onChange={(e) => setLine(i.id, { unitPrice: e.target.value })} />
            </Td>
            <Td num>{money(amountOf(i.id))}</Td>
          </tr>
        ))}
      </LineTable>
      {differs && <p className="text-[13px] text-warning">The PO differs from the quotation. The change is recorded with your name; a line with quantity 0 is left out of the order.</p>}
      </div>
    </Dialog>
  );
}
