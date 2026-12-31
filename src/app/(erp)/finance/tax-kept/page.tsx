"use client";

import { useState } from "react";
import { FormDialog, type Close } from "@/components/erp/form-dialog";
import { date, ListPage, money, Num, put, Stat } from "@/components/erp/kit";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/form-field";
import { useSession } from "@/lib/auth/session";

interface Row {
  id: string;
  no: string;
  date: string;
  vatKept: number;
  aitKept: number;
  vatCertNo: string | null;
  aitCertNo: string | null;
  customer: { name: string };
  company: { name: string };
  invoices: { id: string; no: string }[];
}

const missing = (r: Row) => (r.vatKept > 0 && !r.vatCertNo) || (r.aitKept > 0 && !r.aitCertNo);
const sum = (rows: readonly Row[], of: (r: Row) => number) => money(rows.reduce((t, r) => t + of(r), 0));

export default function TaxKeptPage() {
  const { can } = useSession();
  const [editing, setEditing] = useState<Row | null>(null);
  const [onlyMissing, setOnlyMissing] = useState(false);
  const certificate = (amount: number, no: string | null) =>
    amount > 0 ? (
      <>
        <Num>{money(amount)}</Num>
        <span className={no ? "block text-right text-xs text-ink-faint" : "block text-right text-xs text-warning"}>{no ?? "No certificate"}</span>
      </>
    ) : (
      <Num tone="muted">—</Num>
    );
  return (
    <ListPage<Row>
      title="VAT & AIT certificates"
      subtitle="Tax customers kept back from their payments and paid to the government in our name. Collect the certificate for each, to set it off in the VAT and tax returns."
      endpoint="/api/finance/tax-kept"
      rowFilter={onlyMissing ? missing : undefined}
      rowHref={(r) => `/finance/receipts/${r.id}`}
      rowLabel={(r) => r.no}
      searchText={(r) => `${r.no} ${r.customer.name} ${r.vatCertNo ?? ""} ${r.aitCertNo ?? ""} ${r.invoices.map((i) => i.no).join(" ")}`}
      actions={(reload) => editing && <CertificateDialog row={editing} onClose={(saved) => { setEditing(null); if (saved) reload(); }} />}
      above={(rows) => (
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="VAT kept back" value={sum(rows, (r) => r.vatKept)} />
          <Stat label="AIT kept back" value={sum(rows, (r) => r.aitKept)} />
          <Stat label="Without a certificate" value={sum(rows, (r) => (r.vatCertNo ? 0 : r.vatKept) + (r.aitCertNo ? 0 : r.aitKept))} tone={rows.some(missing) ? "warn" : "good"} hint={onlyMissing ? "Showing only these" : "Click to show only these"} onClick={() => setOnlyMissing(!onlyMissing)} active={onlyMissing} />
        </div>
      )}
      columns={[
        { id: "no", header: "Receipt", cell: (r) => <span className="font-mono text-xs font-semibold">{r.no}</span>, sortValue: (r) => r.no },
        { id: "date", header: "Date", cell: (r) => date(r.date), sortValue: (r) => r.date },
        { id: "customer", header: "Customer", cell: (r) => r.customer.name, sortValue: (r) => r.customer.name },
        { id: "company", header: "Our company", cell: (r) => r.company.name, hideBelow: "lg" },
        { id: "invoices", header: "Invoices", cell: (r) => <span className="font-mono text-xs text-ink-muted">{r.invoices.map((i) => i.no).join(", ") || "—"}</span>, hideBelow: "md" },
        { id: "vat", header: "VAT", cell: (r) => certificate(r.vatKept, r.vatCertNo), sortValue: (r) => r.vatKept, className: "text-right" },
        { id: "ait", header: "AIT", cell: (r) => certificate(r.aitKept, r.aitCertNo), sortValue: (r) => r.aitKept, className: "text-right" },
        { id: "action", header: "", cell: (r) => can("finance:edit") && <Button size="sm" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setEditing(r); }}>Certificate no.</Button> },
      ]}
      footer={(rows) => ({ vat: <Num>{sum(rows, (r) => r.vatKept)}</Num>, ait: <Num>{sum(rows, (r) => r.aitKept)}</Num> })}
    />
  );
}

function CertificateDialog({ row, onClose }: { row: Row; onClose: Close }) {
  const [f, setF] = useState({ vatCertNo: row.vatCertNo ?? "", aitCertNo: row.aitCertNo ?? "" });
  return (
    <FormDialog title={`Certificates of ${row.no}`} description={`${row.customer.name}. A copy can be attached on the receipt.`} button="Save" onSave={() => put(`/api/finance/tax-kept/${row.id}`, f)} onClose={onClose}>
      {row.vatKept > 0 && <TextField label={`VAT certificate no. (${money(row.vatKept)})`} value={f.vatCertNo} onChange={(e) => setF({ ...f, vatCertNo: e.target.value })} hint="Mushak 6.6" />}
      {row.aitKept > 0 && <TextField label={`AIT certificate no. (${money(row.aitKept)})`} value={f.aitCertNo} onChange={(e) => setF({ ...f, aitCertNo: e.target.value })} />}
    </FormDialog>
  );
}
