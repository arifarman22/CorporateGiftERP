"use client";

import { useState } from "react";
import { CompanyFilter, type CompanyName } from "@/components/erp/company-field";
import { date, ListPage, money, Num, PoCell, Status } from "@/components/erp/kit";
import { SelectField } from "@/components/ui/form-field";
import { type OrderPos, poNumbers } from "@/lib/po-numbers";

interface Row {
  id: string;
  no: string;
  date: string;
  dueDate: string | null;
  status: string;
  total: number;
  outstanding: number;
  billNo: string | null;
  billSubmittedAt: string | null;
  billReceivedBy: string | null;
  customer: { name: string };
  company: CompanyName;
  order: OrderPos;
}

const VIEWS: Record<string, (r: Row) => boolean> = {
  submit: (r) => !r.billSubmittedAt && r.outstanding > 0,
  waiting: (r) => !!r.billSubmittedAt && r.outstanding > 0,
  paid: (r) => r.outstanding <= 0,
  all: () => true,
};

/** Every invoice is billed once; this list shows which bills the customer still has to get. */
export default function BillsPage() {
  const [view, setView] = useState("submit");
  const [companyId, setCompanyId] = useState("");
  return (
    <ListPage<Row>
      title="Bill submission"
      subtitle="After the invoice, the bill is printed and given to the customer. Open a line to make the bill, print it and record who received it."
      endpoint="/api/finance/invoices"
      empty="No invoices yet"
      rowFilter={(r) => r.status !== "CANCELLED" && VIEWS[view](r) && (!companyId || r.company.id === companyId)}
      above={(all) => {
        const rows = all.filter((r) => r.status !== "CANCELLED");
        return (
          <div className="flex flex-wrap gap-3">
            <SelectField
              label="Show"
              value={view}
              options={[
                { value: "submit", label: `To submit (${rows.filter(VIEWS.submit).length})` },
                { value: "waiting", label: `Submitted, waiting for payment (${rows.filter(VIEWS.waiting).length})` },
                { value: "paid", label: `Paid (${rows.filter(VIEWS.paid).length})` },
                { value: "all", label: `All (${rows.length})` },
              ]}
              onChange={(e) => setView(e.target.value)}
              className="w-72"
            />
            <CompanyFilter rows={rows} value={companyId} onChange={setCompanyId} />
          </div>
        );
      }}
      poOf={(r) => poNumbers(r.order)}
      rowHref={(r) => `/gifts/bills/${r.id}`}
      rowLabel={(r) => r.billNo ?? r.no}
      searchText={(r) => `${r.billNo ?? ""} ${r.no} ${r.customer.name} ${r.company.name} ${r.order.no} ${r.billReceivedBy ?? ""}`}
      columns={[
        { id: "no", header: "Bill", cell: (r) => <span className="font-mono text-xs font-semibold">{r.billNo ?? <span className="font-sans font-normal text-ink-faint">Not made</span>}</span>, sortValue: (r) => r.billNo ?? "" },
        { id: "invoice", header: "Invoice", cell: (r) => <span className="flex flex-col"><span className="font-mono text-xs">{r.no}</span><span className="text-xs text-ink-faint">{date(r.date)}</span></span>, sortValue: (r) => r.no },
        { id: "customer", header: "Customer", cell: (r) => r.customer.name, sortValue: (r) => r.customer.name },
        { id: "po", header: "PO number", cell: (r) => <PoCell pos={poNumbers(r.order)} />, sortValue: (r) => poNumbers(r.order)[0] ?? "", hideBelow: "md" },
        { id: "submitted", header: "Submitted", cell: (r) => (r.billSubmittedAt ? <span className="flex flex-col"><span>{date(r.billSubmittedAt)}</span>{r.billReceivedBy && <span className="text-xs text-ink-faint">to {r.billReceivedBy}</span>}</span> : <span className={r.outstanding > 0 ? "text-warning" : "text-ink-faint"}>Not yet</span>), sortValue: (r) => r.billSubmittedAt ?? "" },
        { id: "due", header: "Payment due", cell: (r) => (r.dueDate ? date(r.dueDate) : "—"), sortValue: (r) => r.dueDate ?? "", hideBelow: "md" },
        { id: "total", header: "Bill amount", cell: (r) => <Num>{money(r.total)}</Num>, sortValue: (r) => r.total, className: "text-right" },
        { id: "open", header: "Open", cell: (r) => <Num>{money(r.outstanding)}</Num>, sortValue: (r) => r.outstanding, className: "text-right", hideBelow: "sm" },
        { id: "status", header: "Payment", cell: (r) => <Status status={r.status} />, sortValue: (r) => r.status, hideBelow: "sm" },
      ]}
      footer={(rows) => ({ total: <Num>{money(rows.reduce((t, r) => t + r.total, 0))}</Num>, open: <Num>{money(rows.reduce((t, r) => t + r.outstanding, 0))}</Num> })}
    />
  );
}
