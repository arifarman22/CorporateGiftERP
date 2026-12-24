import { Check } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export interface Step {
  label: string;
  done: boolean;
  /** Short progress, e.g. "90 of 100". */
  detail?: string;
  href?: string;
}

/**
 * Where a customer's request stands, from the first inquiry to the payment, and what to do
 * next. The first step that is not done is the current one.
 */
export function Journey({ steps, next, action }: { steps: Step[]; next?: ReactNode; action?: ReactNode }) {
  const current = steps.findIndex((s) => !s.done);
  return (
    <section aria-label="Progress" className="rounded border border-line bg-surface shadow-xs">
      <ol className="flex flex-col gap-2.5 p-4 sm:flex-row sm:gap-0">
        {steps.map((s, i) => {
          const now = i === current;
          const text = (
            <>
              <span className={cn("text-[13px] leading-tight", now ? "font-semibold text-ink" : s.done ? "font-medium text-ink-muted" : "text-ink-faint")}>
                {s.label}
                <span className="sr-only">{s.done ? " (done)" : now ? " (current step)" : " (not started)"}</span>
              </span>
              {s.detail && <span className="text-xs text-ink-faint">{s.detail}</span>}
            </>
          );
          return (
            <li key={s.label} aria-current={now ? "step" : undefined} className="relative flex min-w-0 flex-1 items-center gap-2.5 sm:flex-col sm:gap-1.5 sm:text-center">
              {i > 0 && <span aria-hidden="true" className={cn("absolute top-3 right-1/2 left-[-50%] hidden h-0.5 sm:block", steps[i - 1].done ? "bg-accent-strong" : "bg-line")} />}
              <span
                aria-hidden="true"
                className={cn(
                  "relative z-1 flex size-6.5 shrink-0 items-center justify-center rounded-full border-2 text-xs font-semibold [&_svg]:size-3.5",
                  s.done ? "border-accent-strong bg-accent-strong text-white" : now ? "border-accent-strong bg-surface text-accent-strong dark:text-accent" : "border-line-strong bg-surface text-ink-faint",
                )}
              >
                {s.done ? <Check /> : i + 1}
              </span>
              {s.href ? (
                <Link href={s.href} className="flex min-w-0 flex-col rounded px-1 hover:underline focus-visible:outline-2">
                  {text}
                </Link>
              ) : (
                <span className="flex min-w-0 flex-col px-1">{text}</span>
              )}
            </li>
          );
        })}
      </ol>
      {next && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 border-t border-line bg-accent-soft px-4 py-3">
          <p className="min-w-0 flex-1 text-[13px] text-ink">
            <span className="font-semibold">Next: </span>
            {next}
          </p>
          {action}
        </div>
      )}
    </section>
  );
}
