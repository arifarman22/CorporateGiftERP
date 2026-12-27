"use client";

import { Printer } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { date, Facts, humanize, LineTable, Loaded, money, Panel, Stat, Td, useApi } from "@/components/erp/kit";
import { Attachments } from "@/components/erp/record-extras";
import { usePaymentChange } from "@/components/finance/payment-change";
import { PrintDoc, PrintTable, type PrintCompany } from "@/components/erp/print-doc";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";

interface Receipt {
  id: string;
  no: string;
  date: string;
  amount: number;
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
                <Button variant="primary" onClick={() => window.print()}>
                  <Printer aria-hidden="true" className="size-3.5" />
                  Print / PDF
                </Button>
              </>
            }
          />
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Stat label="Received" value={money(r.amount)} />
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
                      <Td>{date(a.date)}</Td>
                      <Td num>{money(a.amount)}</Td>
                    </tr>
                  ))}
                </LineTable>
              )}
            </Panel>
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
            ...(r.unapplied > 0 ? [[r.allocations.length + 1, "Advance", "—", money(r.unapplied)]] : []),
          ]}
          foot={[["Total received", money(r.amount)]]}
        />
      </PrintDoc>
    </>
  );
}
