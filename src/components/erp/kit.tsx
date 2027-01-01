"use client";

import { ArrowRight, ChevronDown, Plus } from "lucide-react";
import Link from "next/link";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { PageContainer, PageHead } from "@/components/layout/page";
import { buttonClasses } from "@/components/ui/button";
import { DataTable, type Column } from "@/components/ui/data-table";
import { RequiredMark, TextField } from "@/components/ui/form-field";
import { Indicator, type IndicatorColor } from "@/components/ui/indicator";
import { Card, EmptyState, ErrorState, LoadingState } from "@/components/ui/section";
import { useToast } from "@/components/ui/toast";
import { usePending } from "@/hooks/use-pending";
import { useResource } from "@/hooks/use-resource";
import { apiRequest, errorMessage } from "@/lib/api/client";
import { useSession } from "@/lib/auth/session";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/format";
import { formatMoney, formatPct, formatQty } from "@/lib/money";
import type { Permission } from "@/lib/permissions";

/* ─── Data ──────────────────────────────────────────────────────────────── */

/** GET an API path (null = wait). Re-fetches on `reload()` and when the window regains focus. */
export function useApi<T>(path: string | null, options: { live?: boolean } = {}) {
  return useResource<T>(path, () => apiRequest<T>(path!), { refreshOnFocus: options.live ?? true });
}

export const post = <T,>(path: string, body?: unknown) => apiRequest<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
export const put = <T,>(path: string, body: unknown) => apiRequest<T>(path, { method: "PUT", body: JSON.stringify(body) });
export const del = (path: string) => apiRequest<void>(path, { method: "DELETE" });

/**
 * Runs a server action with a spinner on its button (`pending === key`), a toast on success
 * and the server's message on failure. Returns the result, or undefined when it failed.
 */
export function useAction() {
  const { pending, run } = usePending();
  const toast = useToast();
  async function act<T>(key: string, action: () => Promise<T>, success?: string): Promise<T | undefined> {
    try {
      const result = await run(key, action);
      if (success) toast.success(success);
      return result;
    } catch (error) {
      toast.error(errorMessage(error));
      return undefined;
    }
  }
  return { pending, act };
}

/** Shows loading / error states, then renders the data. */
export function Loaded<T>({ state, children }: { state: { data?: T; error?: Error; loading: boolean; reload: () => void }; children: (data: T) => ReactNode }) {
  if (state.data !== undefined) return <>{children(state.data)}</>;
  if (state.error) return <ErrorState message={state.error.message} onRetry={state.reload} />;
  return <LoadingState />;
}

/* ─── Values ────────────────────────────────────────────────────────────── */

export const money = (v: unknown) => formatMoney(v);
export const qty = (v: unknown) => formatQty(v);
export const pct = (v: unknown) => formatPct(v);
export const date = (v: unknown) => formatDate(v as string | null);

export function Num({ children, className, tone }: { children: ReactNode; className?: string; tone?: "good" | "bad" | "muted" }) {
  return (
    <span className={cn("block text-right whitespace-nowrap tabular-nums", tone === "good" && "text-success", tone === "bad" && "text-danger", tone === "muted" && "text-ink-faint", className)}>
      {children}
    </span>
  );
}

/** Signed money: losses in red. */
export function Profit({ value }: { value: number }) {
  return <Num tone={value < 0 ? "bad" : undefined}>{formatMoney(value)}</Num>;
}

/** Numeric column (right-aligned, sortable). */
export function numCol<T>(id: string, header: string, value: (row: T) => number, format: (v: number) => ReactNode = money, extra: Partial<Column<T>> = {}): Column<T> {
  return { id, header, cell: (r) => <Num>{format(value(r))}</Num>, sortValue: value, className: "text-right", ...extra };
}

/* ─── Status ────────────────────────────────────────────────────────────── */

const STATUS_COLORS: Record<string, IndicatorColor> = {
  NEW: "blue",
  SOURCING: "orange",
  QUOTED: "purple",
  WON: "green",
  LOST: "red",
  DRAFT: "gray",
  PENDING_APPROVAL: "orange",
  APPROVED: "blue",
  SENT: "purple",
  ACCEPTED: "green",
  REJECTED: "red",
  EXPIRED: "red",
  SUPERSEDED: "gray",
  CONFIRMED: "blue",
  IN_PROCUREMENT: "orange",
  PARTIALLY_DELIVERED: "yellow",
  DELIVERED: "green",
  CLOSED: "gray",
  CANCELLED: "red",
  ORDERED: "blue",
  PARTIALLY_RECEIVED: "yellow",
  RECEIVED: "green",
  REQUESTED: "gray",
  IN_PROGRESS: "orange",
  READY: "blue",
  UNPAID: "red",
  PARTIALLY_PAID: "orange",
  PAID: "green",
  ISSUED: "blue",
};

export const humanize = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");

export function Status({ status, label }: { status: string; label?: string }) {
  return <Indicator color={STATUS_COLORS[status] ?? "gray"}>{label ?? humanize(status)}</Indicator>;
}

/* ─── Layout pieces ─────────────────────────────────────────────────────── */

export function NewButton({ href, label, permission }: { href: string; label: string; permission?: Permission }) {
  const { can } = useSession();
  if (permission && !can(permission)) return null;
  return (
    <Link href={href} className={buttonClasses("primary")}>
      <Plus aria-hidden="true" className="size-3.5" />
      {label}
    </Link>
  );
}

/** A list page: header, actions, and a searchable, sortable table of what the endpoint returns. */
export function ListPage<T extends { id: string }>({
  title,
  subtitle,
  endpoint,
  columns,
  rowHref,
  rowLabel,
  searchText,
  searchPlaceholder,
  actions,
  footer,
  empty,
  above,
  rowFilter,
  poOf,
}: {
  title: string;
  subtitle?: ReactNode;
  endpoint: string;
  columns: Column<T>[];
  rowHref?: (row: T) => string;
  rowLabel: (row: T) => string;
  searchText: (row: T) => string;
  searchPlaceholder?: string;
  actions?: ReactNode | ((reload: () => void) => ReactNode);
  footer?: (rows: readonly T[]) => Partial<Record<string, ReactNode>>;
  empty?: string;
  above?: (rows: T[]) => ReactNode;
  /** Shows only these rows (`above` still gets all of them). */
  rowFilter?: (row: T) => boolean;
  /** PO numbers a row belongs to. Given, the list has a PO filter and its search finds them too. */
  poOf?: (row: T) => string[];
}) {
  const state = useApi<T[]>(endpoint);
  const [po, setPo] = useState("");
  const wanted = po.trim().toLowerCase();
  const shows = (r: T) => (!rowFilter || rowFilter(r)) && (!wanted || !!poOf?.(r).some((no) => no.toLowerCase().includes(wanted)));
  // Rows exist, but the chosen view hides them all.
  const filtered = (!!rowFilter || !!wanted) && !!state.data?.length;
  return (
    <PageContainer>
      <PageHead title={title} subtitle={subtitle} actions={typeof actions === "function" ? actions(state.reload) : actions} />
      <Loaded state={state}>
        {(rows) => (
          <div className="flex flex-col gap-3">
            {poOf ? (
              <div className="flex flex-wrap items-end gap-3">
                {above?.(rows)}
                <TextField label="PO number" type="search" value={po} onChange={(e) => setPo(e.target.value)} placeholder="Customer or supplier PO" className="w-52" />
              </div>
            ) : (
              above?.(rows)
            )}
            <Card className="overflow-hidden">
              <DataTable
              rows={rows.filter(shows)}
              columns={columns}
              getRowId={(r) => r.id}
              rowHref={rowHref}
              getRowLabel={rowLabel}
              footer={footer}
              search={{ placeholder: searchPlaceholder ?? `Search ${title.toLowerCase()}…`, match: (r, q) => `${searchText(r)} ${poOf?.(r).join(" ") ?? ""}`.toLowerCase().includes(q.toLowerCase()) }}
              emptyState={
                  <EmptyState title={filtered ? "Nothing in this view" : (empty ?? `No ${title.toLowerCase()} yet`)} subtitle={filtered || typeof subtitle !== "string" ? undefined : subtitle}>
                    {!filtered && typeof actions !== "function" && actions}
                  </EmptyState>
                }
              />
            </Card>
          </div>
        )}
      </Loaded>
    </PageContainer>
  );
}

/** The customer's PO first, then our own; more than two are counted. */
export function PoCell({ pos }: { pos: string[] }) {
  if (pos.length === 0) return <span className="text-ink-faint">—</span>;
  return (
    <span className="flex flex-col text-xs" title={pos.join(", ")}>
      <span className="font-medium">{pos[0]}</span>
      {pos[1] && <span className="text-ink-faint">{pos[1]}{pos.length > 2 && ` +${pos.length - 2}`}</span>}
    </span>
  );
}

/** Label/value pairs in a responsive grid (record summaries). */
export function Facts({ items, className }: { items: [string, ReactNode][]; className?: string }) {
  return (
    <dl className={cn("grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4", className)}>
      {items.map(([label, value]) => (
        <div key={label} className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-xs font-medium text-ink-muted">{label}</dt>
          <dd className="text-[13px] break-words text-ink">{value === null || value === undefined || value === "" ? <span className="text-ink-faint">—</span> : value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** KPI tile (figures inherit the ink colour, so a tone can replace it); with `href` the whole tile opens the page behind the number, with `onClick` it is a switch (`active` = on). */
export function Stat({ label, value, hint, tone, href, onClick, active }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "good" | "bad" | "warn"; href?: string; onClick?: () => void; active?: boolean }) {
  const box = "flex flex-col gap-1 rounded border border-line bg-surface p-3.5 shadow-xs";
  const body = (
    <>
      <span className="flex items-center justify-between gap-2 text-[13px] font-medium text-ink-muted">
        {label}
        {href && <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-ink-faint transition-colors group-hover:text-accent-strong" />}
        {onClick && <ChevronDown aria-hidden="true" className={cn("size-4 shrink-0 text-ink-faint transition-transform group-hover:text-accent-strong", active && "rotate-180")} />}
      </span>
      <span className={cn("text-xl font-semibold tracking-tight tabular-nums", tone === "good" && "text-success", tone === "bad" && "text-danger", tone === "warn" && "text-warning")}>{value}</span>
      {hint && <span className="text-xs text-ink-faint">{hint}</span>}
    </>
  );
  if (onClick) {
    return (
      <button type="button" aria-expanded={!!active} onClick={onClick} className={cn(box, "group cursor-pointer text-left transition-colors hover:border-accent-strong focus-visible:outline-2", active && "border-accent-strong bg-accent-soft")}>
        {body}
      </button>
    );
  }
  return href ? (
    <Link href={href} className={cn(box, "group transition-colors hover:border-accent-strong focus-visible:outline-2")}>
      {body}
    </Link>
  ) : (
    <div className={box}>{body}</div>
  );
}

/** Bordered white panel with an optional title row (detail pages). */
export function Panel({ title, actions, children, className, flush }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={cn("rounded border border-line bg-surface shadow-xs", className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          {title && <h2 className="text-sm font-semibold text-ink">{title}</h2>}
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={flush ? "" : "p-4"}>{children}</div>
    </section>
  );
}

/** Plain table for line items inside panels (no search/sort). A heading ending in " *" is a mandatory column. */
export function LineTable({ head, children, foot }: { head: ReactNode[]; children: ReactNode; foot?: ReactNode }) {
  const table = useRef<HTMLTableElement>(null);
  // Headings of number columns sit right, above their figures; the rows decide which columns those are.
  useLayoutEffect(() => {
    const cells = [...(table.current?.tBodies[0]?.rows ?? [])].find((row) => row.cells.length === head.length)?.cells;
    [...(table.current?.tHead?.rows[0]?.cells ?? [])].forEach((th, i) => {
      const cell = cells?.[i];
      th.style.textAlign = cell && (cell.matches(".text-right") || cell.firstElementChild?.matches(".text-right")) ? "right" : "";
    });
  });
  return (
    <div className="overflow-x-auto">
      <table ref={table} className="w-full text-[13px]">
        <thead className="bg-grid-head text-left text-grid-head-ink">
          <tr>
            {head.map((h, i) => (
              <th key={i} className="px-3 py-2 font-semibold whitespace-nowrap">
                {typeof h === "string" && h.endsWith(" *") ? <>{h.slice(0, -2)}<RequiredMark /></> : h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
        {foot && <tfoot className="border-t border-line-strong font-semibold">{foot}</tfoot>}
      </table>
    </div>
  );
}

export function Td({ children, className, num, colSpan }: { children?: ReactNode; className?: string; num?: boolean; colSpan?: number }) {
  return (
    <td colSpan={colSpan} className={cn("px-3 py-2 align-top", num && "text-right whitespace-nowrap tabular-nums", className)}>
      {children}
    </td>
  );
}

/** Progress bar 0–100 for fulfilment columns. */
export function Bar({ value, label }: { value: number; label?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="flex min-w-24 items-center gap-2" title={label}>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-control" role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100} aria-label={label ?? "Progress"}>
        <div className={cn("h-full rounded-full", v >= 100 ? "bg-success" : "bg-accent-strong")} style={{ width: `${v}%` }} />
      </div>
      <span className="w-9 text-right text-xs text-ink-muted tabular-nums">{Math.round(v)}%</span>
    </div>
  );
}
