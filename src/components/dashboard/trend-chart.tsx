"use client";

import { useState } from "react";
import { LineTable, money, Panel, pct, Td } from "@/components/erp/kit";
import { cn } from "@/lib/cn";

interface Month {
  month: string;
  revenue: number;
  grossProfit: number;
}

const SERIES = [
  { key: "revenue", label: "Revenue", color: "var(--viz-blue)" },
  { key: "grossProfit", label: "Gross profit", color: "var(--viz-orange)" },
] as const;

const monthName = (m: string, short = false) =>
  new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: short ? "short" : "long", year: short ? undefined : "numeric", timeZone: "UTC" });
const margin = (t: Month) => (t.revenue ? pct((t.grossProfit / t.revenue) * 100) : "—");
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

/** Round axis values from at or below `min` to at or above `max`; zero is always one of them. */
function axis(min: number, max: number): number[] {
  const rough = (max - min) / 4 || 1;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= rough) ?? rough;
  const ticks: number[] = [];
  for (let i = Math.floor(min / step); i <= Math.ceil(max / step); i++) ticks.push(i * step);
  return ticks;
}

/** Revenue and gross profit per month. Point at a month for its figures; click it to see the dashboard for that month. */
export function TrendChart({ months, selected, onPick }: { months: Month[]; selected: string; onPick: (month: string) => void }) {
  const [table, setTable] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const values = months.flatMap((t) => [t.revenue, t.grossProfit]);
  const empty = values.every((v) => v === 0);
  const ticks = axis(Math.min(0, ...values), Math.max(0, ...values));
  const [low, high] = [ticks[0], ticks[ticks.length - 1]];
  const at = (v: number) => ((v - low) / (high - low)) * 100;
  const label = (v: number) => (Math.max(high, -low) < 10_000 ? v.toLocaleString("en-US") : compact.format(v));
  const tip = active === null ? undefined : months[active];

  return (
    <Panel
      title="Revenue and gross profit by month"
      flush
      actions={
        <div role="group" aria-label="Show as" className="flex rounded border border-line-strong p-0.5">
          {["Chart", "Table"].map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={(name === "Table") === table}
              onClick={() => setTable(name === "Table")}
              className={cn("h-7 rounded-sm px-2.5 text-xs font-medium focus-visible:outline-2", (name === "Table") === table ? "bg-control text-ink" : "text-ink-faint hover:text-ink")}
            >
              {name}
            </button>
          ))}
        </div>
      }
    >
      {table ? (
        <LineTable head={["Month", "Revenue", "Gross profit", "Margin"]}>
          {months.map((t) => (
            <tr key={t.month}>
              <Td>{monthName(t.month)}</Td>
              <Td num>{money(t.revenue)}</Td>
              <Td num className={t.grossProfit < 0 ? "text-danger" : ""}>{money(t.grossProfit)}</Td>
              <Td num>{margin(t)}</Td>
            </tr>
          ))}
        </LineTable>
      ) : empty ? (
        <p className="px-4 py-10 text-center text-[13px] text-ink-muted">Nothing was billed in these 6 months.</p>
      ) : (
        <div className="home-viz p-4">
          <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
            {SERIES.map((s) => (
              <span key={s.key} className="flex items-center gap-1.5">
                <span aria-hidden="true" className="size-2.5 rounded-sm" style={{ background: s.color }} />
                {s.label}
              </span>
            ))}
            <span className="text-ink-faint sm:ml-auto">All customers. Click a month to see it.</span>
          </div>
          <div className="flex">
            <div aria-hidden="true" className="relative h-48 w-12 shrink-0 text-right text-[11px] text-ink-faint tabular-nums">
              {ticks.map((v) => (
                <span key={v} className="absolute right-2 translate-y-1/2 leading-none" style={{ bottom: `${at(v)}%` }}>{label(v)}</span>
              ))}
            </div>
            <div className="relative min-w-0 flex-1" onMouseLeave={() => setActive(null)}>
              <div aria-hidden="true" className="absolute inset-x-0 top-0 h-48">
                {ticks.map((v) => (
                  <span key={v} className={cn("absolute inset-x-0 border-t", v === 0 ? "border-line-strong" : "border-line")} style={{ bottom: `${at(v)}%` }} />
                ))}
              </div>
              <div className="relative flex">
                {months.map((t, i) => (
                  <button
                    key={t.month}
                    type="button"
                    aria-pressed={selected === t.month}
                    aria-label={`${monthName(t.month)}: revenue ${money(t.revenue)}, gross profit ${money(t.grossProfit)}, margin ${margin(t)}`}
                    onMouseEnter={() => setActive(i)}
                    onFocus={() => setActive(i)}
                    onBlur={() => setActive(null)}
                    onClick={() => onPick(t.month)}
                    className={cn("min-w-0 flex-1 cursor-pointer rounded focus-visible:outline-2", active === i && "bg-ink/5", selected === t.month && "bg-accent/15")}
                  >
                    <span className="relative mx-auto flex h-48 w-3/5 max-w-12 gap-0.5">
                      {SERIES.map((s) => {
                        const v = t[s.key];
                        return (
                          <span key={s.key} className="relative flex-1">
                            <span
                              className={cn("absolute inset-x-0", v < 0 ? "rounded-b" : "rounded-t")}
                              style={{ background: s.color, bottom: `${at(Math.min(v, 0))}%`, height: `${at(Math.abs(v) + low)}%`, minHeight: v ? 2 : 0 }}
                            />
                          </span>
                        );
                      })}
                    </span>
                    <span className={cn("block py-2 text-xs", selected === t.month ? "font-semibold text-ink" : "text-ink-muted")}>{monthName(t.month, true)}</span>
                  </button>
                ))}
              </div>
              {tip && active !== null && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 z-10 w-44 rounded border border-line bg-surface p-2.5 text-xs shadow-lg"
                  // Beside the month, on whichever side has room, so its bars stay visible.
                  style={active < months.length / 2 ? { left: `${((active + 1) / months.length) * 100}%` } : { right: `${((months.length - active) / months.length) * 100}%` }}
                >
                  <p className="mb-1.5 text-ink-muted">{monthName(tip.month)}</p>
                  {SERIES.map((s) => (
                    <p key={s.key} className="flex items-center gap-1.5 py-0.5">
                      <span className="h-0.5 w-3 shrink-0" style={{ background: s.color }} />
                      <span className="font-semibold text-ink tabular-nums">{money(tip[s.key])}</span>
                      <span className="truncate text-ink-faint">{s.label}</span>
                    </p>
                  ))}
                  <p className="mt-1 text-ink-faint">Margin {margin(tip)}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </Panel>
  );
}
