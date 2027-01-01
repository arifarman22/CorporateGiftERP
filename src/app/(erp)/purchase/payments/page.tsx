"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { date, humanize, ListPage, money, Num, PoCell } from "@/components/erp/kit";
import { type OrderPos, poNumbers } from "@/lib/po-numbers";
import { SupplierPaymentDialog } from "@/components/purchase/payment-dialog";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/auth/session";

interface Row {
  id: string;
  no: string;
  date: string;
  amount: number;
  method: string;
  extra: number;
  account: { name: string } | null;
  reference: string | null;
  supplier: { name: string };
  po: { id: string; no: string; giftOrder: OrderPos | null } | null;
}

export default function SupplierPaymentsPage() {
  const { can } = useSession();
  const [paying, setPaying] = useState(false);
  return (
    <ListPage<Row>
      title="Supplier payments"
      subtitle="Money paid to suppliers. Outstanding balances are in Finance › Payables."
      endpoint="/api/purchase/payments"
      actions={(reload) => (
        <>
          {can("finance:create") && (
            <Button variant="primary" onClick={() => setPaying(true)}>
              <Plus aria-hidden="true" className="size-3.5" />
              Pay supplier
            </Button>
          )}
          {paying && <SupplierPaymentDialog onClose={(saved) => { setPaying(false); if (saved) reload(); }} />}
        </>
      )}
      rowHref={(r) => `/purchase/payments/${r.id}`}
      rowLabel={(r) => r.no}
      searchText={(r) => `${r.no} ${r.supplier.name} ${r.reference ?? ""} ${r.po?.no ?? ""}`}
      poOf={(r) => (r.po ? [r.po.no, ...poNumbers(r.po.giftOrder)] : [])}
      columns={[
        { id: "no", header: "Payment", cell: (r) => <span className="font-mono text-xs font-semibold">{r.no}</span>, sortValue: (r) => r.no },
        { id: "date", header: "Date", cell: (r) => date(r.date), sortValue: (r) => r.date },
        { id: "supplier", header: "Supplier", cell: (r) => r.supplier.name, sortValue: (r) => r.supplier.name },
        { id: "method", header: "Method", cell: (r) => `${humanize(r.method)}${r.reference ? ` · ${r.reference}` : ""}`, hideBelow: "md" },
        { id: "account", header: "From account", cell: (r) => r.account?.name ?? "—", sortValue: (r) => r.account?.name ?? "", hideBelow: "md" },
        { id: "po", header: "PO", cell: (r) => <PoCell pos={r.po ? [r.po.no, ...poNumbers(r.po.giftOrder)] : []} />, sortValue: (r) => r.po?.no ?? "", hideBelow: "md" },
        { id: "amount", header: "Amount", cell: (r) => <Num>{money(r.amount)}{r.extra > 0 && <span className="block text-xs text-warning">extra {money(r.extra)}</span>}</Num>, sortValue: (r) => r.amount, className: "text-right" },
      ]}
      footer={(rows) => ({ amount: <Num>{money(rows.reduce((t, r) => t + r.amount, 0))}</Num> })}
    />
  );
}
