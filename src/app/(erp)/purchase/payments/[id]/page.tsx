"use client";

import { Printer } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { date, Facts, humanize, Loaded, money, Panel, useApi } from "@/components/erp/kit";
import { PrintDoc, PrintTable, type PrintCompany } from "@/components/erp/print-doc";
import { Attachments } from "@/components/erp/record-extras";
import { usePaymentChange } from "@/components/finance/payment-change";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";

interface Payment {
  id: string;
  no: string;
  date: string;
  amount: number;
  extra: number;
  method: string;
  reference: string | null;
  notes: string | null;
  supplier: { id: string; name: string; address: string | null; phone: string | null };
  account: { id: string; name: string } | null;
  po: { id: string; no: string; company: PrintCompany; giftOrder: { id: string; no: string } | null } | null;
}

export default function SupplierPaymentPage() {
  const { id } = useParams<{ id: string }>();
  const state = useApi<Payment>(`/api/purchase/payments/${id}`);
  return <Loaded state={state}>{(p) => <PaymentView payment={p} reload={state.reload} />}</Loaded>;
}

/** One payment to a supplier: the account it left, its signed copies and its corrections. */
function PaymentView({ payment: p, reload }: { payment: Payment; reload: () => void }) {
  const change = usePaymentChange("payment", p, reload);
  const link = "text-accent-strong hover:underline";
  return (
    <>
      <div className="print:hidden">
        <PageContainer>
          <PageHead
            title={p.no}
            subtitle={`Payment to ${p.supplier.name}`}
            actions={
              <>
                {change.actions}
                <Button variant="primary" onClick={() => window.print()}>
                  <Printer aria-hidden="true" className="size-3.5" />
                  Print voucher
                </Button>
              </>
            }
          />
          <div className="flex flex-col gap-4">
            {p.extra > 0 && <p className="rounded border border-warning/30 bg-warning/10 px-3 py-2 text-[13px] text-warning">{money(p.extra)} of this was paid extra, above what was owed. It stays with the supplier for the next bill.</p>}
            <Panel>
              <Facts
                items={[
                  ["Amount", <span key="a" className="text-base font-semibold">BDT {money(p.amount)}</span>],
                  ["Paid from account", p.account && `${p.account.name} (−)`],
                  ["Method", humanize(p.method)],
                  ["Date", date(p.date)],
                  ["Supplier", <Link key="s" href={`/masters/suppliers/${p.supplier.id}`} className={link}>{p.supplier.name}</Link>],
                  ["Ordered By", p.po?.company.name],
                  ["Purchase order", p.po && <Link key="p" href={`/purchase/orders/${p.po.id}`} className={link}>{p.po.no}</Link>],
                  ["Sales order", p.po?.giftOrder && <Link key="o" href={`/gifts/orders/${p.po.giftOrder.id}`} className={link}>{p.po.giftOrder.no}</Link>],
                  ["Reference", p.reference],
                  ["Notes", p.notes],
                ]}
              />
            </Panel>
            {change.panel}
            <Attachments entityType="SUPPLIER_PAYMENT" entityId={p.id} title="Proof copies (signed voucher, cheque, bill)" />
          </div>
        </PageContainer>
      </div>
      <PrintDoc
        company={p.po?.company}
        title="Payment voucher"
        meta={[
          ["Voucher no.", p.no],
          ["Date", date(p.date)],
          ["Paid by", humanize(p.method)],
          ...(p.reference ? ([["Reference", p.reference]] as [string, string][]) : []),
        ]}
        party={{ name: p.supplier.name, lines: [p.supplier.address, p.supplier.phone] }}
        partyLabel="Paid to"
        footer={p.notes ? <p className="whitespace-pre-line">{p.notes}</p> : undefined}
        signatures={["Prepared by", "Received by", "Authorised signature"]}
      >
        <PrintTable head={["#", "Against", "From account", "Amount (BDT)"]} numeric={[3]} rows={[[1, p.po ? `Purchase order ${p.po.no}` : "Supplier account", p.account?.name ?? "—", money(p.amount)]]} foot={[["Total paid", money(p.amount)]]} />
      </PrintDoc>
    </>
  );
}
