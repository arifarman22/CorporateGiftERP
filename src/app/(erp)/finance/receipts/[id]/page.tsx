"use client";

import { Printer, Undo2 } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { date, Facts, humanize, LineTable, Loaded, money, Panel, Stat, Td, useApi } from "@/components/erp/kit";
import { Attachments } from "@/components/erp/record-extras";
import { usePaymentChange } from "@/components/finance/payment-change";
import { PrintDoc, PrintTable, type PrintCompany } from "@/components/erp/print-doc";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { RefundDialog } from "@/components/finance/refund-dialog";
import { useSession } from "@/lib/auth/session";

interface Receipt {
  id: string;
  no: string;
  date: string;
  /** With the tax kept back; `money` is what arrived. */
  amount: number;
  money: number;
  vatKept: number;
  aitKept: number;
  vatCertNo: string | null;
  aitCertNo: string | null;
  refunds: { id: string; no: string; date: string; amount: number; reason: string; account: { name: string } }[];
  method: string;
  reference: string | null;
  notes: string | null;
  applied: number;
  unapplied: number;
  account: { id: string; name: string } | null;
  giftOrder: { id: string; no: string } | null;
  company: PrintCompany;
  customer: { id: string; name: string; billingAddress: string | null; phone: string | null };
  allocations: { id: string; date: string; amount: number; invoice: { id: string; no: string; total: number; order: { no: string; customerPoNo: string | null } } }[];
}

export default function ReceiptPage() {
  const { id } = useParams<{ id: string }>();
  const state = useApi<Receipt>(`/api/finance/receipts/${id}`);
  return <Loaded state={state}>{(r) => <ReceiptView receipt={r} reload={state.reload} />}</Loaded>;
}

/** Payment received from a customer, with a printable money receipt. */
function ReceiptView({ receipt: r, reload }: { receipt: Receipt; reload: () => void }) {
  const change = usePaymentChange("receipt", r, reload);
  const { can } = useSession();
  const [refunding, setRefunding] = useState(false);
  const kept = r.vatKept + r.aitKept;
  return (
    <>
      <div className="print:hidden">
        <PageContainer>
          <PageHead
            title={r.no}
            subtitle={`Money receipt · ${r.customer.name}`}
            actions={
              <>
                {change.actions}
                {r.unapplied > 0 && can("finance:approve") && (
                  <Button onClick={() => setRefunding(true)}>
                    <Undo2 aria-hidden="true" className="size-3.5" />
                    Refund
                  </Button>
                )}
                {refunding && <RefundDialog receipt={r} onClose={(saved) => { setRefunding(false); if (saved) reload(); }} />}
                <Button variant="primary" onClick={() => window.print()}>
                  <Printer aria-hidden="true" className="size-3.5" />
                  Print / PDF
                </Button>
              </>
            }
          />
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Stat label="Received" value={money(r.amount)} hint={kept ? `${money(r.money)} money + ${money(kept)} VAT / AIT kept back` : undefined} />
              <Stat label="Applied to invoices" value={money(r.applied)} />
              <Stat label="Held as advance" value={money(r.unapplied)} />
            </div>
            <Panel>
              <Facts
                items={[
                  ["Customer", <Link key="c" href={`/masters/customers/${r.customer.id}`} className="text-accent-strong hover:underline">{r.customer.name}</Link>],
                  ["Received by", r.company.name],
                  ["Date", date(r.date)],
                  ["Method", humanize(r.method)],
                  ["Into account", r.account && `${r.account.name} (+)`],
                  ...(r.vatKept ? ([["VAT kept back", `${money(r.vatKept)} · ${r.vatCertNo ? `certificate ${r.vatCertNo}` : "certificate not received"}`]] as [string, string][]) : []),
                  ...(r.aitKept ? ([["AIT kept back", `${money(r.aitKept)} · ${r.aitCertNo ? `certificate ${r.aitCertNo}` : "certificate not received"}`]] as [string, string][]) : []),
                  ["Advance for order", r.giftOrder && <Link key="o" href={`/gifts/orders/${r.giftOrder.id}`} className="text-accent-strong hover:underline">{r.giftOrder.no}</Link>],
                  ["Reference", r.reference],
                  ["Notes", r.notes],
                ]}
              />
            </Panel>
            <Panel title="Applied to" flush>
              {r.allocations.length === 0 ? (
                <p className="p-4 text-[13px] text-ink-faint">Not applied to an invoice yet.</p>
              ) : (
                <LineTable head={["Invoice", "Order", "Date", "Amount"]}>
                  {r.allocations.map((a) => (
                    <tr key={a.id}>
                      <Td>
                        <Link href={`/gifts/invoices/${a.invoice.id}`} className="font-mono text-xs font-semibold text-accent-strong hover:underline">{a.invoice.no}</Link>
                      </Td>
                      <Td className="font-mono text-xs">{a.invoice.order.no}</Td>
                      <Td>{date(a.date)}{a.amount < 0 ? " · freed by a credit note" : ""}</Td>
                      <Td num>{money(a.amount)}</Td>
                    </tr>
                  ))}
                </LineTable>
              )}
            </Panel>
            {r.refunds.length > 0 && (
              <Panel title="Refunded" flush>
                <LineTable head={["Refund", "Date", "From account", "Reason", "Amount"]}>
                  {r.refunds.map((x) => (
                    <tr key={x.id}>
                      <Td><Link href="/finance/refunds" className="font-mono text-xs font-semibold text-accent-strong hover:underline">{x.no}</Link></Td>
                      <Td>{date(x.date)}</Td>
                      <Td>{x.account.name} (−)</Td>
                      <Td className="text-ink-muted">{x.reason}</Td>
                      <Td num>{money(x.amount)}</Td>
                    </tr>
                  ))}
                </LineTable>
              </Panel>
            )}
            {change.panel}
            <Attachments entityType="CUSTOMER_RECEIPT" entityId={r.id} title="Proof copies (signed receipt, cheque, deposit slip)" />
          </div>
        </PageContainer>
      </div>
      <PrintDoc
        company={r.company}
        title="Money receipt"
        meta={[
          ["Receipt no.", r.no],
          ["Date", date(r.date)],
          ["Paid by", humanize(r.method)],
          ...(r.reference ? ([["Reference", r.reference]] as [string, string][]) : []),
        ]}
        party={{ name: r.customer.name, lines: [r.customer.billingAddress, r.customer.phone] }}
        partyLabel="Received with thanks from"
        footer={r.notes ? <p className="whitespace-pre-line">{r.notes}</p> : undefined}
        signatures={["Received by", "Authorised signature"]}
      >
        <PrintTable
          head={["#", "Against", "Your PO", "Amount (BDT)"]}
          numeric={[3]}
          rows={[
            ...r.allocations.map((a, i) => [i + 1, `Invoice ${a.invoice.no}`, a.invoice.order.customerPoNo ?? "—", money(a.amount)]),
            ...r.refunds.map((x, i) => [r.allocations.length + i + 1, `Refunded ${x.no}`, "—", money(x.amount)]),
            ...(r.unapplied > 0 ? [[r.allocations.length + r.refunds.length + 1, "Advance", "—", money(r.unapplied)]] : []),
          ]}
          foot={[
            ...(kept ? ([["Money received", money(r.money)], ...(r.vatKept ? [["VAT deducted at source", money(r.vatKept)]] : []), ...(r.aitKept ? [["AIT deducted at source", money(r.aitKept)]] : [])] as [string, string][]) : []),
            ["Total received", money(r.amount)],
          ]}
        />
      </PrintDoc>
    </>
  );
}
