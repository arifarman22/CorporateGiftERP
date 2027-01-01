"use client";

import Link from "next/link";
import { useState } from "react";
import { date, LineTable, money, Panel, Td } from "@/components/erp/kit";
import { ReportPage } from "@/components/erp/report";
import { SelectField, TextField } from "@/components/ui/form-field";
import { cn } from "@/lib/cn";
import { MONEY_FMT } from "@/lib/export";

interface Row {
  id: string;
  entryNo: string;
  date: string;
  kind: string;
  label: string;
  documentNo: string | null;
  href: string;
  party: string | null;
  memo: string | null;
  /** The PO and order numbers it belongs to. */
  pos: string[];
  amount: number;
  /** Change of cash and bank together. */
  money: number;
  lines: { id: string; code: string; account: string; money: boolean; change: number }[];
}

const signed = (v: number) => (v > 0 ? `+ ${money(v)}` : `− ${money(-v)}`);

/** Every entry of the books in plain words, with the accounts it raised and lowered. */
export default function TransactionsPage() {
  const [kind, setKind] = useState("");
  const [search, setSearch] = useState("");
  const [po, setPo] = useState("");
  const shown = (rows: Row[]) => rows.filter((r) => (!kind || r.kind === kind) && r.pos.join(" ").toLowerCase().includes(po.trim().toLowerCase()) && `${r.label} ${r.documentNo} ${r.party} ${r.memo} ${r.lines.map((l) => l.account).join(" ")}`.toLowerCase().includes(search.toLowerCase()));
  return (
    <ReportPage<Row[], Row>
      title="All transactions"
      endpoint="/api/finance/transactions"
      extraFilters={
        <>
          <SelectField label="Show" value={kind} onChange={(e) => setKind(e.target.value)} options={KINDS} className="w-56" />
          <TextField label="Search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Customer, supplier, number…" className="w-56" />
          <TextField label="PO or order number" value={po} onChange={(e) => setPo(e.target.value)} placeholder="Customer PO, our PO…" className="w-48" />
        </>
      }
      exportRows={(d) => ({
        rows: shown(d),
        columns: [
          { header: "Date", value: (r) => date(r.date) },
          { header: "What happened", value: (r) => r.label },
          { header: "Document", value: (r) => r.documentNo ?? "" },
          { header: "PO / order", value: (r) => r.pos.join(", ") },
          { header: "Party", value: (r) => r.party ?? "" },
          { header: "Accounts", value: (r) => r.lines.map((l) => `${l.account} ${signed(l.change)}`).join("; ") },
          { header: "Cash and bank", value: (r) => r.money, numFmt: MONEY_FMT },
        ],
      })}
    >
      {(d) => {
        const rows = shown(d);
        return (
          <div className="flex flex-col gap-3">
            <Panel flush>
              <LineTable head={["Date", "What happened", "Accounts up (+) and down (−)", "Cash and bank"]}>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <Td className="whitespace-nowrap">{date(r.date)}</Td>
                    <Td className="min-w-56">
                      <Link href={r.href} className="font-medium text-accent-strong hover:underline">{r.label}</Link>
                      <span className="block">{r.party}</span>
                      <span className="block text-xs text-ink-faint">{[r.documentNo, r.memo].filter(Boolean).join(" · ")}</span>
                      {r.pos.length > 0 && <span className="block text-xs text-ink-faint">PO / order: {r.pos.join(", ")}</span>}
                    </Td>
                    <Td className="min-w-72">
                      {r.lines.map((l) => (
                        <span key={l.id} className="flex justify-between gap-4">
                          <span className={cn(l.money && "font-semibold")}>{l.account}</span>
                          <span className={cn("whitespace-nowrap tabular-nums", l.change > 0 ? "text-success" : "text-danger")}>{signed(l.change)}</span>
                        </span>
                      ))}
                    </Td>
                    <Td num className={cn("font-semibold", !r.money ? "text-ink-faint" : r.money > 0 ? "text-success" : "text-danger")}>{r.money ? signed(r.money) : "no money moved"}</Td>
                  </tr>
                ))}
              </LineTable>
              {rows.length === 0 && <p className="p-4 text-[13px] text-ink-faint">Nothing found for this period.</p>}
            </Panel>
            <p className="text-xs text-ink-faint">Every transaction changes at least two accounts. Accounts payable + means we owe more to a supplier; accounts receivable + means a customer owes us more.</p>
          </div>
        );
      }}
    </ReportPage>
  );
}

const KINDS = [
  { value: "", label: "Everything" },
  { value: "CUSTOMER_RECEIPT", label: "Money from customers" },
  { value: "SUPPLIER_PAYMENT", label: "Payments to suppliers" },
  { value: "GOODS_RECEIPT", label: "Goods received" },
  { value: "GIFT_DELIVERY", label: "Deliveries" },
  { value: "GIFT_INVOICE", label: "Invoices" },
  { value: "GIFT_CREDIT_NOTE", label: "Credit notes" },
  { value: "RECEIPT_ALLOCATION", label: "Advances used" },
  { value: "GIFT_EXPENSE", label: "Order costs" },
  { value: "GIFT_SAMPLE", label: "Sample costs" },
  { value: "OFFICE_EXPENSE", label: "Office costs" },
  { value: "CUSTOMER_REFUND", label: "Refunds to customers" },
  { value: "SALARY_SHEET", label: "Salary sheets" },
  { value: "SALARY_PAYMENT", label: "Salaries paid" },
  { value: "SALARY_ADVANCE", label: "Salary advances" },
  { value: "FIXED_ASSET", label: "Fixed assets bought" },
  { value: "DEPRECIATION", label: "Depreciation" },
  { value: "ASSET_DISPOSAL", label: "Fixed assets sold" },
  { value: "MONEY_TRANSFER", label: "Transfers" },
  { value: "OPENING_BALANCE", label: "Opening balances" },
  { value: "STOCK_ADJUSTMENT", label: "Stock adjustments" },
  { value: "MANUAL", label: "Journal vouchers" },
];
