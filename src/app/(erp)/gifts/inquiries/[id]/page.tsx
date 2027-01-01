"use client";

import { FileText, Pencil, RotateCcw, XCircle } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { Activities, Attachments } from "@/components/erp/record-extras";
import { date, Facts, Loaded, money, Panel, post, Status, useAction, useApi } from "@/components/erp/kit";
import { draftOf, InquiryForm, unitCost } from "@/components/gifts/inquiry-form";
import { LostDialog } from "@/components/gifts/lost-dialog";
import { Journey } from "@/components/gifts/journey";
import { SamplesPanel, type Sample } from "@/components/gifts/samples-panel";
import { SourcingItem, type InquiryItem } from "@/components/gifts/sourcing";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { SelectField, TextField } from "@/components/ui/form-field";
import { useSession } from "@/lib/auth/session";
import { NUMBER } from "@/lib/form-check";
import { PRICING_METHODS } from "@/lib/pricing-methods";

interface Inquiry {
  id: string;
  no: string;
  date: string;
  status: string;
  contactPerson: string | null;
  ownerName: string | null;
  dueDate: string | null;
  requiredBy: string | null;
  followUpDate: string | null;
  occasion: string | null;
  budget: number | null;
  notes: string | null;
  lostReason: string | null;
  customer: { id: string; code: string; name: string; phone: string | null };
  company: { name: string };
  items: InquiryItem[];
  quotations: { id: string; no: string; revision: number; date: string; status: string }[];
  samples: Sample[];
  orders: { id: string; no: string; date: string; status: string }[];
}

const OPEN = ["NEW", "SOURCING", "QUOTED"];

export default function InquiryPage() {
  const { id } = useParams<{ id: string }>();
  const state = useApi<Inquiry>(`/api/gifts/inquiries/${id}`);
  const [editing, setEditing] = useState(false);
  return (
    <Loaded state={state}>
      {(inq) =>
        editing ? (
          <InquiryForm id={inq.id} title={`Edit ${inq.no}`} initial={draftOf(inq as never)} onDone={(saved) => { setEditing(false); if (saved) state.reload(); }} />
        ) : (
          <InquiryView inq={inq} reload={state.reload} onEdit={() => setEditing(true)} />
        )
      }
    </Loaded>
  );
}

function InquiryView({ inq, reload, onEdit }: { inq: Inquiry; reload: () => void; onEdit: () => void }) {
  const { can } = useSession();
  const router = useRouter();
  const { pending, act } = useAction();
  const [quoting, setQuoting] = useState(false);
  const [losing, setLosing] = useState(false);
  const open = OPEN.includes(inq.status);
  const editable = open && can("gifts:edit");
  const samplePrice = inq.samples.filter((s) => s.addToPrice).reduce((t, s) => t + s.cost, 0);
  const estCost = inq.items.reduce((t, i) => t + i.qty * unitCost(i as never), 0) + samplePrice;

  const quote = inq.quotations.find((q) => q.status !== "SUPERSEDED");
  const order = inq.orders[0];

  return (
    <PageContainer>
      <PageHead
        title={inq.no}
        indicator={<Status status={inq.status} />}
        subtitle={`${inq.customer.name}${inq.occasion ? ` · ${inq.occasion}` : ""}`}
        actions={
          <>
            {editable && (
              <Button onClick={onEdit}>
                <Pencil aria-hidden="true" className="size-3.5" />
                Edit
              </Button>
            )}
            {open && can("gifts:edit") && (
              <Button onClick={() => setLosing(true)}>
                <XCircle aria-hidden="true" className="size-3.5" />
                Mark lost
              </Button>
            )}
            {inq.status === "LOST" && can("gifts:edit") && (
              <Button loading={pending === "reopen"} onClick={() => void act("reopen", () => post(`/api/gifts/inquiries/${inq.id}/status`, { status: "NEW" }), "Inquiry reopened").then(reload)}>
                <RotateCcw aria-hidden="true" className="size-3.5" />
                Reopen
              </Button>
            )}
            {open && can("gifts:create") && (
              <Button variant="primary" onClick={() => setQuoting(true)}>
                <FileText aria-hidden="true" className="size-3.5" />
                Create quotation
              </Button>
            )}
          </>
        }
      />
      <div className="flex flex-col gap-4">
        {inq.status !== "LOST" && (
          <Journey
            steps={[
              { label: "Inquiry", done: true, detail: date(inq.date) },
              { label: "Quotation", done: !!order || ["SENT", "ACCEPTED"].includes(quote?.status ?? ""), detail: quote?.no, href: quote && `/gifts/quotations/${quote.id}` },
              { label: "Sales order", done: !!order, detail: order?.no, href: order && `/gifts/orders/${order.id}` },
            ]}
            next={
              order ? (
                <>delivery, billing and payment are on <Link href={`/gifts/orders/${order.id}`} className="font-semibold text-accent-strong underline dark:text-accent">order {order.no}</Link>.</>
              ) : quote ? (
                <>continue on <Link href={`/gifts/quotations/${quote.id}`} className="font-semibold text-accent-strong underline dark:text-accent">quotation {quote.no}</Link>.</>
              ) : (
                "add supplier prices to the items below, then create the quotation."
              )
            }
          />
        )}
        <Panel>
          <Facts
            items={[
              ["Customer", <Link key="c" href={`/masters/customers/${inq.customer.id}`} className="text-accent-strong hover:underline">{inq.customer.name}</Link>],
              ["Ordered By", inq.company.name],
              ["Contact", inq.contactPerson],
              ["Assigned employee", inq.ownerName],
              ["Inquiry date", date(inq.date)],
              ["Quotation Submission", inq.dueDate ? date(inq.dueDate) : null],
              ["Required delivery", inq.requiredBy ? date(inq.requiredBy) : null],
              ["Next follow-up", inq.followUpDate ? date(inq.followUpDate) : null],
              ["Customer budget", inq.budget !== null ? money(inq.budget) : null],
              ["Estimated cost", <span key="e">{money(estCost)}{samplePrice > 0 && <span className="block text-xs text-ink-faint">with sample price {money(samplePrice)}</span>}</span>],
            ]}
          />
          {inq.notes && <p className="mt-3 border-t border-line pt-3 text-[13px] whitespace-pre-wrap text-ink-muted">{inq.notes}</p>}
          {inq.lostReason && <p className="mt-3 rounded border border-danger/30 bg-danger/10 px-3 py-2 text-[13px] text-danger">Lost: {inq.lostReason}</p>}
        </Panel>

        {(inq.quotations.length > 0 || inq.orders.length > 0) && (
          <Panel title="Quotations and orders">
            <ul className="flex flex-col gap-1.5">
              {inq.quotations.map((q) => (
                <li key={q.id} className="flex flex-wrap items-center gap-2 text-[13px]">
                  <Link href={`/gifts/quotations/${q.id}`} className="font-mono text-xs font-semibold text-accent-strong hover:underline">
                    {q.no} rev {q.revision}
                  </Link>
                  <span className="text-ink-faint">{date(q.date)}</span>
                  <Status status={q.status} />
                </li>
              ))}
              {inq.orders.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center gap-2 text-[13px]">
                  <Link href={`/gifts/orders/${o.id}`} className="font-mono text-xs font-semibold text-accent-strong hover:underline">
                    {o.no}
                  </Link>
                  <span className="text-ink-faint">Sales order · {date(o.date)}</span>
                  <Status status={o.status} />
                </li>
              ))}
            </ul>
          </Panel>
        )}

        <h2 className="mt-1 text-sm font-semibold text-ink">Items, costing and supplier offers</h2>
        {inq.items.map((item) => (
          <SourcingItem key={item.id} item={item} editable={editable} onChange={reload} />
        ))}

        <SamplesPanel inquiryId={inq.id} samples={inq.samples} open={open} editable={can("gifts:edit")} onChange={reload} />
        <div className="grid gap-4 lg:grid-cols-2">
          <Activities entityType="GIFT_INQUIRY" entityId={inq.id} />
          <Attachments entityType="GIFT_INQUIRY" entityId={inq.id} />
        </div>
      </div>

      {quoting && <QuoteDialog inquiryId={inq.id} onClose={(qid) => { setQuoting(false); if (qid) router.push(`/gifts/quotations/${qid}`); }} />}
      {losing && (
        <LostDialog
          onClose={async (reason) => {
            setLosing(false);
            if (reason) {
              await act("lost", () => post(`/api/gifts/inquiries/${inq.id}/status`, { status: "LOST", reason }), "Inquiry marked lost");
              reload();
            }
          }}
        />
      )}
    </PageContainer>
  );
}

function QuoteDialog({ inquiryId, onClose }: { inquiryId: string; onClose: (quotationId?: string) => void }) {
  const { pending, act } = useAction();
  const settings = useApi<{ gifts: { defaultPricingMethod: string; defaultMarginPct: number } }>("/api/settings", { live: false }).data?.gifts;
  /** As typed; before that the usual method and profit from Settings. */
  const [typed, setTyped] = useState<{ method?: string; pct?: string }>({});
  const method = typed.method ?? settings?.defaultPricingMethod ?? "MARKUP";
  const pctValue = typed.pct ?? String(settings?.defaultMarginPct ?? 20);
  return (
    <Dialog
      open
      title="Create quotation"
      description="Every item is priced from its unit cost, with its share of the sample price. You can change prices on the draft."
      onClose={() => onClose()}
      onSubmit={async (e) => {
        e.preventDefault();
        const q = await act("save", () => post<{ id: string }>(`/api/gifts/inquiries/${inquiryId}/quotations`, { pricingMethod: method, pct: pctValue === "" ? undefined : Number(pctValue) }), "Draft quotation created");
        if (q) onClose(q.id);
      }}
      footer={
        <>
          <Button onClick={() => onClose()}>Cancel</Button>
          <Button type="submit" variant="primary" loading={pending === "save"}>
            Create draft
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <SelectField
          label="Pricing method" required
          value={method}
          options={PRICING_METHODS}
          onChange={(e) => setTyped({ ...typed, method: e.target.value })}
        />
        <TextField label={method === "MARGIN" ? "Margin profit %" : "Markup profit %"} required {...NUMBER} inputMode="decimal" value={pctValue} onChange={(e) => setTyped({ ...typed, pct: e.target.value })} hint="You can change it here, and the usual one under Settings" />
      </div>
    </Dialog>
  );
}
