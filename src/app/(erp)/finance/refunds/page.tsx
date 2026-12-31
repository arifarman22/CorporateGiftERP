"use client";

import Link from "next/link";
import { useState } from "react";
import { date, ListPage, money, Num, post, useAction } from "@/components/erp/kit";
import { ReasonDialog } from "@/components/erp/reason-dialog";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/auth/session";

interface Row {
  id: string;
  no: string;
  date: string;
  amount: number;
  reason: string;
  reference: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  customer: { name: string };
  company: { name: string };
  receipt: { id: string; no: string };
  account: { name: string };
}

export default function RefundsPage() {
  const { can } = useSession();
  const { act } = useAction();
  const [cancelling, setCancelling] = useState<Row | null>(null);
  return (
    <ListPage<Row>
      title="Refunds to customers"
      subtitle="Unused advances given back. Open the receipt to make a refund; for a paid invoice, issue a credit note first."
      endpoint="/api/finance/refunds"
      rowLabel={(r) => r.no}
      searchText={(r) => `${r.no} ${r.customer.name} ${r.receipt.no} ${r.reason}`}
      actions={(reload) =>
        cancelling && (
          <ReasonDialog title={`Cancel ${cancelling.no}`} label="Why is it cancelled? The money is held as an advance of the customer again." confirm="Cancel refund" onClose={(reason) => { setCancelling(null); if (reason) void act("cancel", () => post(`/api/finance/refunds/${cancelling.id}/cancel`, { reason }), "Refund cancelled").then(reload); }} />
        )
      }
      columns={[
        { id: "no", header: "Refund", cell: (r) => <span className="font-mono text-xs font-semibold">{r.no}</span>, sortValue: (r) => r.no },
        { id: "date", header: "Date", cell: (r) => date(r.date), sortValue: (r) => r.date },
        { id: "customer", header: "Customer", cell: (r) => r.customer.name, sortValue: (r) => r.customer.name },
        { id: "company", header: "Paid by", cell: (r) => r.company.name, hideBelow: "lg" },
        { id: "receipt", header: "Receipt", cell: (r) => <Link href={`/finance/receipts/${r.receipt.id}`} className="font-mono text-xs text-accent-strong hover:underline">{r.receipt.no}</Link>, sortValue: (r) => r.receipt.no },
        { id: "account", header: "From account", cell: (r) => `${r.account.name} (−)`, hideBelow: "md" },
        { id: "reason", header: "Reason", cell: (r) => <span className="text-ink-muted">{r.cancelledAt ? `Cancelled: ${r.cancelReason}` : r.reason}</span>, hideBelow: "md" },
        { id: "amount", header: "Amount", cell: (r) => <Num className={r.cancelledAt ? "text-ink-faint line-through" : undefined}>{money(r.amount)}</Num>, sortValue: (r) => r.amount, className: "text-right" },
        { id: "action", header: "", cell: (r) => !r.cancelledAt && can("finance:approve") && <Button size="sm" onClick={() => setCancelling(r)}>Cancel refund</Button> },
      ]}
      footer={(rows) => ({ amount: <Num>{money(rows.filter((r) => !r.cancelledAt).reduce((t, r) => t + r.amount, 0))}</Num> })}
    />
  );
}
