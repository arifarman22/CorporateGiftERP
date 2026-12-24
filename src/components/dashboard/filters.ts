"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";
import { yearStart } from "@/components/erp/report";
import { todayIso } from "@/lib/validation";

export const PERIODS = [
  { value: "month", label: "This month" },
  { value: "last", label: "Last month" },
  { value: "quarter", label: "Last 3 months" },
  { value: "year", label: "This year" },
  { value: "custom", label: "Choose dates" },
];

export interface DashboardFilters {
  period: string;
  from: string;
  to: string;
  customerId: string;
  ownerId: string;
  /** Tile whose records are listed ("" = none). */
  show: string;
  /** Last day of the monthly chart, kept while one of its months is picked ("" = `to`). */
  trendTo: string;
}

const isoDay = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);

/** First and last day of a named period, as YYYY-MM-DD. */
function periodDates(period: string): { from: string; to: string } {
  const to = todayIso();
  const [y, m] = to.split("-").map(Number);
  if (period === "month") return { from: isoDay(y, m, 1), to };
  if (period === "last") return { from: isoDay(y, m - 1, 1), to: isoDay(y, m, 0) };
  if (period === "quarter") return { from: isoDay(y, m - 2, 1), to };
  return { from: yearStart(), to };
}

/** The days of one month (YYYY-MM), ending today for the current month. */
export function monthDates(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number);
  const end = isoDay(y, m + 1, 0);
  const today = todayIso();
  return { from: `${month}-01`, to: end > today && month === today.slice(0, 7) ? today : end };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Dashboard filters, kept in the address so Back and reload return to the same view. */
export function useDashboardFilters() {
  const params = useSearchParams();
  const f = useMemo<DashboardFilters>(() => {
    const text = (name: string) => params.get(name) ?? "";
    const day = (name: string, fallback: string) => (DATE.test(text(name)) ? text(name) : fallback);
    const period = PERIODS.some((p) => p.value === text("period")) ? text("period") : "year";
    const dates = periodDates(period);
    return {
      period,
      from: period === "custom" ? day("from", dates.from) : dates.from,
      to: period === "custom" ? day("to", dates.to) : dates.to,
      customerId: text("customerId"),
      ownerId: text("ownerId"),
      show: text("show"),
      trendTo: day("trendTo", ""),
    };
  }, [params]);

  const setF = useCallback(
    (change: Partial<DashboardFilters>) => {
      const next = { ...f, ...change };
      // Another period moves the chart along, unless the change says where it stays.
      if ((change.period || change.from || change.to) && change.trendTo === undefined) next.trendTo = "";
      const query = new URLSearchParams();
      if (next.period !== "year") query.set("period", next.period);
      if (next.period === "custom") {
        query.set("from", next.from);
        query.set("to", next.to);
        if (next.trendTo) query.set("trendTo", next.trendTo);
      }
      for (const name of ["customerId", "ownerId", "show"] as const) if (next[name]) query.set(name, next[name]);
      window.history.replaceState(null, "", query.size ? `?${query}` : window.location.pathname);
    },
    [f],
  );
  return [f, setF] as const;
}
