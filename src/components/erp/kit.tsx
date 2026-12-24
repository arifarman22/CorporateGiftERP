"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { PageContainer, PageHead } from "@/components/layout/page";
import { buttonClasses } from "@/components/ui/button";
import { DataTable, type Column } from "@/components/ui/data-table";
import { Indicator, type IndicatorColor } from "@/components/ui/indicator";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/section";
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
  actions,
  footer,
  empty,
  above,
  rowFilter,
}: {
  title: string;
  subtitle?: ReactNode;
  endpoint: string;
  columns: Column<T>[];
  rowHref?: (row: T) => string;
  rowLabel: (row: T) => string;
  searchText: (row: T) => string;
  actions?: ReactNode | ((reload: () => void) => ReactNode);
  footer?: (rows: readonly T[]) => Partial<Record<string, ReactNode>>;
  empty?: string;
  above?: (rows: T[]) => ReactNode;
  /** Shows only these rows (`above` still gets all of them). */
  rowFilter?: (row: T) => boolean;
}) {
  const state = useApi<T[]>(endpoint);
  return (
    <PageContainer>
      <PageHead title={title} subtitle={subtitle} actions={typeof actions === "function" ? actions(state.reload) : actions} />
      <Loaded state={state}>
        {(rows) => (
          <div className="flex flex-col gap-3">
            {above?.(rows)}
            <DataTable
              rows={rowFilter ? rows.filter(rowFilter) : rows}
              columns={columns}
              getRowId={(r) => r.id}
              rowHref={rowHref}
              getRowLabel={rowLabel}
              footer={footer}
              search={{ placeholder: "Search…", match: (r, q) => searchText(r).toLowerCase().includes(q.toLowerCase()) }}
              emptyState={<EmptyState title={empty ?? `No ${title.toLowerCase()} yet`} />}
            />
          </div>
        )}
      </Loaded>
    </PageContainer>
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

/** KPI tile. */
export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "good" | "bad" | "warn" }) {
  return (
    <div className="flex flex-col gap-1 rounded border border-line bg-surface p-3.5 shadow-xs">
      <span className="text-xs font-medium text-ink-muted">{label}</span>
      <span className={cn("text-xl font-semibold tracking-tight text-ink tabular-nums", tone === "good" && "text-success", tone === "bad" && "text-danger", tone === "warn" && "text-warning")}>{value}</span>
      {hint && <span className="text-xs text-ink-faint">{hint}</span>}
    </div>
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

/** Plain table for line items inside panels (no search/sort). */
export function LineTable({ head, children, foot }: { head: ReactNode[]; children: ReactNode; foot?: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        <thead className="bg-grid-head text-left text-grid-head-ink">
          <tr>
            {head.map((h, i) => (
              <th key={i} className="px-3 py-2 font-semibold whitespace-nowrap">
                {h}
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
    <td colSpan={colSpan} className={cn("px-3 py-2 align-top text-ink", num && "text-right whitespace-nowrap tabular-nums", className)}>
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
