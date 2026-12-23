"use client";

import { ArrowDownNarrowWide, ArrowUpNarrowWide, ChevronDown, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { formatDateTime, shortTimeAgo } from "@/lib/format";
import { Button, buttonClasses } from "./button";
import { DropdownMenu, type MenuItem } from "./dropdown-menu";
import { CONTROL, Checkbox } from "./form-field";
import { InfiniteScrollFooter, SCROLL_BATCH, useGrowingList } from "./infinite-scroll";
import { EmptyState } from "./section";

export interface Column<T> {
  id: string;
  header: string;
  /** `index` is the row's 0-based position in the shown (sorted, searched) rows. */
  cell: (row: T, index: number) => ReactNode;
  /** Makes the column sortable. */
  sortValue?: (row: T) => string | number;
  className?: string;
  /** Hide on narrow screens. */
  hideBelow?: "sm" | "md" | "lg";
}

interface DataTableProps<T> {
  rows: readonly T[];
  columns: readonly Column<T>[];
  getRowId: (row: T) => string;
  /** Opens the record when the row is clicked. */
  rowHref?: (row: T) => string;
  /** Label of the row for screen readers / selection checkboxes. */
  getRowLabel: (row: T) => string;
  search?: { placeholder: string; match: (row: T, query: string) => boolean };
  /** ISO timestamp shown as a compact age in the last column ("Last Updated On" sort). */
  modifiedAt?: (row: T) => string;
  /** Actions for the selected rows (shown when any row is checked). */
  bulkActions?: (selected: T[], clearSelection: () => void) => MenuItem[];
  emptyState?: ReactNode;
  /** Total row under the table: content per column id, computed from the searched rows. */
  footer?: (rows: readonly T[]) => Partial<Record<string, ReactNode>>;
  /** Rows are the pages fetched from the server so far: show them all and load the next page on scroll. */
  serverPage?: ServerPage;
  /** Rows added per scroll step; the first entry is used (kept for callers that once chose page sizes). */
  pages?: readonly number[];
  /**
   * Report grid (Managerium-style lists): no selection column and no sort bar — a sortable
   * column sorts from its header — with sentence-case headings and a ruled total row.
   */
  sheet?: boolean;
}

/** Server-side infinite scroll: `rows` holds every page loaded so far. */
export interface ServerPage {
  total: number;
  hasMore: boolean;
  loading: boolean;
  onLoadMore: () => void;
}

const MODIFIED = "__modified";

const HIDE: Record<NonNullable<Column<unknown>["hideBelow"]>, string> = {
  sm: "hidden sm:table-cell",
  md: "hidden md:table-cell",
  lg: "hidden lg:table-cell",
};

/**
 * ERPNext list view body: search, sort, selection with bulk actions and
 * infinite scroll (the next rows load as the user nears the bottom). Data is
 * filtered client-side.
 */
export function DataTable<T>({
  rows,
  columns,
  getRowId,
  rowHref,
  getRowLabel,
  search,
  modifiedAt,
  bulkActions,
  emptyState,
  footer,
  serverPage,
  pages,
  sheet = false,
}: DataTableProps<T>) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const sortable = useMemo(() => columns.filter((column) => column.sortValue), [columns]);
  const [sortBy, setSortBy] = useState<string>(modifiedAt ? MODIFIED : (sortable[0]?.id ?? ""));
  const [descending, setDescending] = useState(true);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matches = needle && search ? rows.filter((row) => search.match(row, needle)) : [...rows];
    const valueOf =
      sortBy === MODIFIED && modifiedAt
        ? (row: T) => modifiedAt(row)
        : sortable.find((column) => column.id === sortBy)?.sortValue;
    if (valueOf) {
      matches.sort((a, b) => {
        const left = valueOf(a);
        const right = valueOf(b);
        const order =
          typeof left === "number" && typeof right === "number"
            ? left - right
            : String(left).localeCompare(String(right), undefined, { numeric: true });
        return descending ? -order : order;
      });
    }
    return matches;
  }, [rows, query, search, sortBy, descending, sortable, modifiedAt]);

  const growing = useGrowingList(filtered, query, Math.max(pages?.[0] ?? SCROLL_BATCH, SCROLL_BATCH));
  const shown = serverPage ? filtered : growing.shown;
  const footerCells = footer?.(filtered);
  const ids = new Set(rows.map(getRowId));
  const selectedRows = rows.filter((row) => selected.has(getRowId(row)));
  // Derived from `rows`, so deleted or reloaded-away rows drop out of the selection.
  const selectedCount = selectedRows.length;
  const allShownSelected = shown.length > 0 && shown.every((row) => selected.has(getRowId(row)));
  const clearSelection = () => setSelected(new Set());

  const toggleRow = (id: string, checked: boolean) =>
    setSelected((current) => {
      const next = new Set([...current].filter((value) => ids.has(value)));
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });

  const toggleAll = (checked: boolean) =>
    setSelected(checked ? new Set(shown.map(getRowId)) : new Set());

  function openRow(event: MouseEvent<HTMLTableRowElement>, row: T) {
    if (!rowHref) return;
    const target = event.target as HTMLElement;
    if (target.closest("a, button, input, label")) return;
    router.push(rowHref(row));
  }

  /** Sheet headers: the active column flips direction, another column becomes the sort. */
  const sortFromHeader = (id: string) => {
    if (sortBy === id) setDescending((value) => !value);
    else setSortBy(id);
  };

  const sortOptions = [
    ...(modifiedAt ? [{ id: MODIFIED, label: "Last Updated On" }] : []),
    ...sortable.map((column) => ({ id: column.id, label: column.header })),
  ];

  return (
    <div className="flex flex-col">
      {(search || (!sheet && sortOptions.length > 0)) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
          {search && (
            <label className="relative w-full sm:w-56">
              <span className="sr-only">{search.placeholder}</span>
              <Search aria-hidden="true" className="pointer-events-none absolute top-1.5 left-2 size-4 text-ink-faint" />
              <input
                type="search"
                value={query}
                placeholder={search.placeholder}
                onChange={(event) => setQuery(event.target.value)}
                className={cn(CONTROL, "h-7 pl-7")}
              />
            </label>
          )}
          {!sheet && sortOptions.length > 0 && (
            <div className="ml-auto flex items-center">
              <Button
                size="icon"
                className="rounded-r-none"
                aria-label={descending ? "Sorted descending, switch to ascending" : "Sorted ascending, switch to descending"}
                onClick={() => setDescending((value) => !value)}
              >
                {descending ? <ArrowDownNarrowWide /> : <ArrowUpNarrowWide />}
              </Button>
              <label className="relative">
                <span className="sr-only">Sort by</span>
                <select
                  value={sortBy}
                  onChange={(event) => setSortBy(event.target.value)}
                  className="h-7 appearance-none rounded-l-none rounded-r border border-l-0 border-line-strong bg-surface pr-7 pl-2 text-xs font-medium text-ink hover:bg-hover focus-visible:outline-2"
                >
                  {sortOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <ChevronDown aria-hidden="true" className="pointer-events-none absolute top-1.5 right-2 size-4 text-ink-faint" />
              </label>
            </div>
          )}
        </div>
      )}

      {rows.length === 0 || filtered.length === 0 ? (
        rows.length === 0 ? (
          (emptyState ?? <EmptyState title="Nothing here yet" />)
        ) : (
          <EmptyState title="No matching records">Try a different search.</EmptyState>
        )
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className={cn("bg-grid-head text-grid-head-ink", sheet ? "text-xs" : "text-[12px]")}>
              <tr className={sheet ? "border-y border-grid-head-line" : "border-b-2 border-grid-head-rule"}>
                {!sheet && (
                  <th scope="col" className="w-10 border-r border-grid-head-line px-2.5 py-2">
                    <Checkbox
                      aria-label="Select all rows"
                      checked={allShownSelected}
                      onChange={(event) => toggleAll(event.target.checked)}
                    />
                  </th>
                )}
                {columns.map((column, index) => (
                  <th
                    key={column.id}
                    scope="col"
                    aria-sort={sheet && column.sortValue && sortBy === column.id ? (descending ? "descending" : "ascending") : undefined}
                    className={cn(
                      "border-r border-grid-head-line px-2.5 py-2 font-semibold whitespace-nowrap",
                      sheet && "first:border-l last:border-r",
                      column.hideBelow && HIDE[column.hideBelow],
                      column.className,
                    )}
                  >
                    {sheet && column.sortValue ? (
                      <button type="button" onClick={() => sortFromHeader(column.id)} className="inline-flex items-center gap-1 font-bold hover:underline focus-visible:outline-2">
                        {column.header}
                        {sortBy === column.id && (descending ? <ArrowDownNarrowWide aria-hidden="true" className="size-3.5" /> : <ArrowUpNarrowWide aria-hidden="true" className="size-3.5" />)}
                      </button>
                    ) : index === 0 && selectedCount > 0 ? (
                      <span className="flex items-center gap-3">
                        <span className="font-bold normal-case">{selectedCount} selected</span>
                        {bulkActions && (
                          <DropdownMenu
                            align="start"
                            items={bulkActions(selectedRows, clearSelection)}
                            trigger={
                              <>
                                Actions <ChevronDown />
                              </>
                            }
                            triggerClassName={buttonClasses("secondary", "sm")}
                          />
                        )}
                      </span>
                    ) : (
                      column.header
                    )}
                  </th>
                ))}
                {modifiedAt && (
                  <th scope="col" className="px-2.5 py-2 text-right font-bold whitespace-nowrap normal-case">
                    {shown.length} of {filtered.length}
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {shown.map((row, rowIndex) => {
                const id = getRowId(row);
                const isSelected = selected.has(id);
                return (
                  <tr
                    key={id}
                    onClick={(event) => openRow(event, row)}
                    className={cn(
                      "border-b border-grid-line last:border-b-0 hover:bg-grid-hover",
                      rowHref && "cursor-pointer",
                      isSelected && "bg-accent-soft",
                    )}
                  >
                    {!sheet && (
                      <td className="border-r border-grid-line px-2.5 py-2 align-top">
                        <Checkbox
                          aria-label={`Select ${getRowLabel(row)}`}
                          checked={isSelected}
                          onChange={(event) => toggleRow(id, event.target.checked)}
                        />
                      </td>
                    )}
                    {columns.map((column) => (
                      <td
                        key={column.id}
                        className={cn(
                          "border-r border-grid-line px-2.5 py-2 align-top text-ink",
                          sheet && "first:border-l",
                          column.hideBelow && HIDE[column.hideBelow],
                          column.className,
                        )}
                      >
                        {column.cell(row, rowIndex)}
                      </td>
                    ))}
                    {modifiedAt && (
                      <td className="px-2.5 py-2 text-right align-top text-xs whitespace-nowrap text-ink-faint">
                        <time dateTime={modifiedAt(row)} title={formatDateTime(modifiedAt(row))}>
                          {shortTimeAgo(modifiedAt(row))}
                        </time>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
            {footerCells && (
              <tfoot className={cn("bg-canvas text-ink", sheet ? "border-y border-grid-line font-bold" : "border-t border-line-strong font-medium")}>
                <tr>
                  {!sheet && <td className="py-2.5 pl-4" />}
                  {columns.map((column) => (
                    <td
                      key={column.id}
                      className={cn(sheet ? "border-r border-grid-line px-2.5 py-1.5 first:border-l" : "py-2.5 pr-4", column.hideBelow && HIDE[column.hideBelow], column.className)}
                    >
                      {footerCells[column.id]}
                    </td>
                  ))}
                  {modifiedAt && <td />}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}

      {serverPage ? (
        rows.length > 0 && (
          <InfiniteScrollFooter
            shown={rows.length}
            total={serverPage.total}
            hasMore={serverPage.hasMore}
            loading={serverPage.loading}
            onLoadMore={serverPage.onLoadMore}
          />
        )
      ) : (
        filtered.length > 0 && (
          <InfiniteScrollFooter shown={shown.length} total={filtered.length} hasMore={growing.hasMore} onLoadMore={growing.loadMore} />
        )
      )}
    </div>
  );
}
