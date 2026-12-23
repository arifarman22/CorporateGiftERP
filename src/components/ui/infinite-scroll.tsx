"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { cn } from "@/lib/cn";
import { Button } from "./button";
import { Spinner } from "./spinner";

/** How many rows each scroll step adds when the caller does not say. */
export const SCROLL_BATCH = 50;

/**
 * Client-side infinite scroll: shows the first `batch` items and grows by `batch`
 * as the user scrolls. Starts over whenever `resetKey` changes (a new search,
 * filter or tab), so the list never opens half-way down. Pass a primitive (or a
 * memoised value) as the key: a fresh array each render would reset every render.
 */
export function useGrowingList<T>(items: readonly T[], resetKey: unknown = items.length, batch = SCROLL_BATCH) {
  const [state, setState] = useState({ key: resetKey, count: batch });
  const count = Object.is(state.key, resetKey) ? state.count : batch;
  const loadMore = useCallback(
    () => setState((current) => ({ key: resetKey, count: (Object.is(current.key, resetKey) ? current.count : batch) + batch })),
    [resetKey, batch],
  );
  return {
    shown: items.slice(0, count),
    total: items.length,
    hasMore: count < items.length,
    loadMore,
  };
}

export interface ScrollPage<T> {
  rows: readonly T[];
  total: number;
}

interface InfiniteState<T> {
  key: string | null;
  rows: T[];
  total: number;
  /** Pages loaded so far (1-based count). */
  pages: number;
  error?: Error;
  loading: boolean;
}

/**
 * Server-side infinite scroll: loads page 1 for `key`, then appends the next page
 * each time `loadMore()` runs. A new `key` (search, filters, refresh counter)
 * starts again from page 1. `reload()` re-fetches every page loaded so far so a
 * refresh keeps the user's scroll position.
 */
export function useInfiniteRows<T>(
  key: string | null,
  loadPage: (page: number, pageSize: number) => Promise<ScrollPage<T>>,
  pageSize = SCROLL_BATCH,
  { refreshOnFocus = false }: { refreshOnFocus?: boolean } = {},
) {
  const [state, setState] = useState<InfiniteState<T>>({ key: null, rows: [], total: 0, pages: 0, loading: false });
  const loaderRef = useRef(loadPage);
  const requestRef = useRef(0);
  useEffect(() => {
    loaderRef.current = loadPage;
  });

  const fetchPages = useCallback(
    (forKey: string, from: number, to: number, base: T[]) => {
      const request = ++requestRef.current;
      setState((current) => ({ ...current, key: forKey, loading: true, error: undefined }));
      const pages = Array.from({ length: to - from + 1 }, (_, index) => loaderRef.current(from + index, pageSize));
      Promise.all(pages).then(
        (results) => {
          if (request !== requestRef.current) return;
          const rows = [...base, ...results.flatMap((result) => result.rows)];
          setState({ key: forKey, rows, total: results.at(-1)?.total ?? rows.length, pages: to, loading: false });
        },
        (error: unknown) => {
          if (request !== requestRef.current) return;
          setState((current) => ({
            ...current,
            loading: false,
            error: error instanceof Error ? error : new Error(String(error)),
          }));
        },
      );
    },
    [pageSize],
  );

  useEffect(() => {
    if (key === null) return;
    // Starting over for a new key is the point of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchPages(key, 1, 1, []);
  }, [key, fetchPages]);

  const current = state.key === key;
  const rows = current ? state.rows : [];
  const total = current ? state.total : 0;
  const loaded = current && state.pages > 0;
  const hasMore = loaded && rows.length < total;

  const loadMore = useCallback(() => {
    if (key === null || !current || state.loading || !hasMore) return;
    fetchPages(key, state.pages + 1, state.pages + 1, state.rows);
  }, [key, current, state.loading, state.pages, state.rows, hasMore, fetchPages]);

  const reload = useCallback(() => {
    if (key === null) return;
    fetchPages(key, 1, Math.max(1, current ? state.pages : 1), []);
  }, [key, current, state.pages, fetchPages]);

  const reloadRef = useRef(reload);
  useEffect(() => {
    reloadRef.current = reload;
  });
  useEffect(() => {
    if (key === null || !refreshOnFocus) return;
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") reloadRef.current();
    };
    window.addEventListener("focus", refreshIfVisible);
    document.addEventListener("visibilitychange", refreshIfVisible);
    return () => {
      window.removeEventListener("focus", refreshIfVisible);
      document.removeEventListener("visibilitychange", refreshIfVisible);
    };
  }, [key, refreshOnFocus]);

  return {
    /** Undefined until the first page for this key arrives. */
    data: loaded ? { rows, total } : undefined,
    rows,
    total,
    hasMore,
    error: current ? state.error : undefined,
    /** True for the first page of a key. */
    loading: key !== null && (!current || (state.loading && state.pages === 0)),
    /** True while a further page (or a reload) is on its way. */
    loadingMore: current && state.loading && state.pages > 0,
    loadMore,
    reload,
  };
}

/**
 * Calls `onReach` when `ref` comes within reach of the viewport (or of any
 * scrolling container around it). Re-observed whenever `shown` changes, so a
 * batch too short to push the element out of view still triggers the next one.
 */
function useReachEnd(
  ref: RefObject<HTMLElement | null>,
  enabled: boolean,
  shown: number,
  onReach: () => void,
  target: (node: HTMLElement) => Element = (node) => node,
) {
  const reachRef = useRef(onReach);
  useEffect(() => {
    reachRef.current = onReach;
  });
  useEffect(() => {
    const node = ref.current;
    if (!node || !enabled || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) reachRef.current();
      },
      { rootMargin: "0px 0px 400px 0px" },
    );
    observer.observe(target(node));
    return () => observer.disconnect();
    // `target` is a pure lookup; re-running on `shown` re-finds the last row.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, enabled, shown]);
}

/**
 * What the footer watches. Normally itself; but when the list just above it
 * scrolls inside its own box, the footer is always on screen, so it watches that
 * list's last row instead (an observer sees clipping by any scrolling ancestor).
 */
function footerTarget(footer: HTMLElement): Element {
  // The footer may sit in a wrapper of its own: step out until there is a list before it.
  let anchor: HTMLElement = footer;
  for (let hops = 0; hops < 3 && !anchor.previousElementSibling && anchor.parentElement; hops++) anchor = anchor.parentElement;
  const rows = anchor.previousElementSibling?.querySelectorAll("tbody > tr");
  const last = rows?.[rows.length - 1];
  if (!last) return footer;
  for (let element = last.parentElement; element && element !== anchor.parentElement; element = element.parentElement) {
    const overflow = getComputedStyle(element).overflowY;
    if (overflow === "auto" || overflow === "scroll") return last;
  }
  return footer;
}

/**
 * Invisible end-of-list marker for lists that scroll inside their own box: place
 * it as the last child of that box and pass `observe={false}` to the footer.
 */
export function ScrollSentinel({ shown, hasMore, loading = false, onLoadMore }: { shown: number; hasMore: boolean; loading?: boolean; onLoadMore: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useReachEnd(ref, hasMore && !loading, shown, onLoadMore);
  return <div ref={ref} aria-hidden="true" className="h-px" />;
}

interface InfiniteScrollFooterProps {
  shown: number;
  total: number;
  hasMore: boolean;
  onLoadMore: () => void;
  loading?: boolean;
  noun?: string;
  className?: string;
  /** False when a `ScrollSentinel` inside the list's own scroll box does the watching. */
  observe?: boolean;
}

/**
 * Bottom of an infinitely scrolling list. A sentinel loads the next batch when it
 * comes within reach of the viewport (or of any scrolling container around the
 * list), a spinner shows while it loads, and a "Load more" button stays as the
 * keyboard and fallback path.
 */
export function InfiniteScrollFooter({ shown, total, hasMore, onLoadMore, loading = false, noun = "records", className, observe = true }: InfiniteScrollFooterProps) {
  const sentinel = useRef<HTMLDivElement>(null);
  useReachEnd(sentinel, observe && hasMore && !loading, shown, onLoadMore, footerTarget);

  if (total === 0) return null;

  return (
    <div
      ref={sentinel}
      className={cn("flex min-h-11 flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t border-line bg-canvas px-4 py-2 text-xs text-ink-muted", className)}
    >
      <p aria-live="polite" className="tabular-nums">
        Showing <span className="font-medium text-ink">{shown}</span> of <span className="font-medium text-ink">{total}</span> {noun}
      </p>
      {loading ? (
        <Spinner className="size-4" label="Loading more…" />
      ) : hasMore ? (
        <Button size="sm" variant="ghost" className="min-h-6" onClick={onLoadMore}>
          Load more
        </Button>
      ) : (
        <span className="text-ink-faint">All {noun} loaded</span>
      )}
    </div>
  );
}
