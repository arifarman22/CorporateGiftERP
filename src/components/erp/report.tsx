"use client";

import { FileDown, FileSpreadsheet, Printer } from "lucide-react";
import { useState, type ReactNode } from "react";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/form-field";
import { exportCsv, exportExcel, type ExportColumn } from "@/lib/export";
import { formatDate } from "@/lib/format";
import { todayIso } from "@/lib/validation";
import { Loaded, useAction, useApi } from "./kit";
import { useLookups } from "./lookups";

export const yearStart = () => `${todayIso().slice(0, 4)}-01-01`;

export interface ReportFilter {
  from: string;
  to: string;
}

/**
 * Report page: date filter (period or as-of), PDF (print), Excel and CSV export of the rows
 * the page supplies, and the report body.
 */
export function ReportPage<T, R = unknown>({
  title,
  subtitle,
  endpoint,
  asOf,
  byCompany,
  extraFilters,
  extraQuery = "",
  exportRows,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  /** API path without the query string. */
  endpoint: string;
  /** Only a "to" date (balance sheet, aging). */
  asOf?: boolean;
  /** Can be shown for one of our companies; "common" adds what belongs to all of them together. */
  byCompany?: boolean | "common";
  extraFilters?: ReactNode;
  extraQuery?: string;
  /** Flat rows + columns used for Excel and CSV export. */
  exportRows?: (data: T) => { columns: ExportColumn<R>[]; rows: R[] };
  /** Extra header buttons (given a reload function). */
  actions?: (reload: () => void) => ReactNode;
  children: (data: T, filter: ReportFilter) => ReactNode;
}) {
  const [filter, setFilter] = useState<ReportFilter>({ from: yearStart(), to: todayIso() });
  const [companyId, setCompanyId] = useState("");
  const companies = useLookups()?.companies ?? [];
  const company = companyId === "none" ? "Common costs" : companies.find((c) => c.id === companyId)?.name;
  const state = useApi<T>(`${endpoint}?from=${filter.from}&to=${filter.to}${companyId && `&companyId=${companyId}`}${extraQuery}`, { live: false });
  const { pending, act } = useAction();
  const period = `${company ? `${company} · ` : ""}${asOf ? `As of ${formatDate(filter.to)}` : `${formatDate(filter.from)} to ${formatDate(filter.to)}`}`;
  const file = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${filter.to}`;

  return (
    <PageContainer>
      <PageHead
        title={title}
        subtitle={subtitle ?? period}
        actions={
          <>
            {actions?.(state.reload)}
            <Button onClick={() => window.print()}>
              <Printer aria-hidden="true" className="size-3.5" />
              PDF
            </Button>
            {exportRows && (
              <>
                <Button
                  loading={pending === "xlsx"}
                  disabled={!state.data}
                  onClick={() => state.data && act("xlsx", async () => { const x = exportRows(state.data!); await exportExcel(file, title, x.columns, x.rows, period); })}
                >
                  <FileSpreadsheet aria-hidden="true" className="size-3.5" />
                  Excel
                </Button>
                <Button disabled={!state.data} onClick={() => { if (!state.data) return; const x = exportRows(state.data); exportCsv(file, x.columns, x.rows); }}>
                  <FileDown aria-hidden="true" className="size-3.5" />
                  CSV
                </Button>
              </>
            )}
          </>
        }
      />
      <div className="mb-3 flex flex-wrap items-end gap-3 rounded border border-line bg-surface p-3 shadow-xs print:hidden">
        {!asOf && <TextField label="From" type="date" value={filter.from} onChange={(e) => setFilter((f) => ({ ...f, from: e.target.value || f.from }))} className="w-40" />}
        <TextField label={asOf ? "As of" : "To"} type="date" value={filter.to} onChange={(e) => setFilter((f) => ({ ...f, to: e.target.value || f.to }))} className="w-40" />
        {byCompany && companies.length > 1 && (
          <SelectField
            label="Our company"
            value={companyId}
            options={[{ value: "", label: "All companies" }, ...companies.map((c) => ({ value: c.id, label: c.name })), ...(byCompany === "common" ? [{ value: "none", label: "Common to all (shared office cost)" }] : [])]}
            onChange={(e) => setCompanyId(e.target.value)}
            className="w-60"
          />
        )}
        {extraFilters}
      </div>
      <p className="mb-2 hidden text-sm text-ink-muted print:block">{period}</p>
      <Loaded state={state}>{(data) => children(data, filter)}</Loaded>
    </PageContainer>
  );
}
