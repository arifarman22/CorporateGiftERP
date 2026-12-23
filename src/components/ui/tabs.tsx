"use client";

import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/cn";

export interface TabItem<T extends string = string> {
  id: T;
  label: string;
  /** Small count shown after the label. */
  badge?: ReactNode;
}

interface TabsProps<T extends string> {
  tabs: readonly TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  /** @deprecated Every tab bar now uses the blue accent underline; kept for existing callers. */
  tone?: "default" | "accent";
  /** "underline" (default) or "folder": wrapping title-case tabs, the selected one filled blue. */
  variant?: "underline" | "folder";
  /** Content of the selected tab. */
  children: ReactNode;
  className?: string;
  panelClassName?: string;
}

/**
 * ERPNext form tabs (underlined) plus the selected panel. Follows the WAI-ARIA
 * tabs pattern: arrow keys, Home and End move between tabs.
 */
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  variant = "underline",
  children,
  className,
  panelClassName,
}: TabsProps<T>) {
  const baseId = useId();
  const refs = useRef(new Map<T, HTMLButtonElement>());
  const tabId = (id: T) => `${baseId}-tab-${id}`;
  const panelId = `${baseId}-panel`;

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = tabs.findIndex((tab) => tab.id === value);
    let next: number | null = null;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = tabs.length - 1;
    if (next === null) return;
    event.preventDefault();
    onChange(tabs[next].id);
    refs.current.get(tabs[next].id)?.focus();
  }

  return (
    <>
      <div
        role="tablist"
        aria-label={label}
        onKeyDown={onKeyDown}
        className={cn(
          variant === "folder"
            ? "flex flex-wrap gap-1 border-b border-line"
            : "flex gap-4 overflow-x-auto overflow-y-hidden overscroll-x-contain border-b border-line px-3 [scrollbar-width:none] sm:gap-5 sm:px-5 [&::-webkit-scrollbar]:hidden",
          className,
        )}
      >
        {tabs.map((tab) => {
          const selected = tab.id === value;
          return (
            <button
              key={tab.id}
              ref={(element) => {
                if (element) refs.current.set(tab.id, element);
                else refs.current.delete(tab.id);
              }}
              type="button"
              role="tab"
              id={tabId(tab.id)}
              aria-selected={selected}
              aria-controls={selected ? panelId : undefined}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(tab.id)}
              className={cn(
                variant === "folder" &&
                  "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-t-md px-4 text-[15px] whitespace-nowrap transition-colors focus-visible:outline-2 pointer-coarse:min-h-11",
                variant === "folder" && !selected && "text-ink-muted hover:bg-control hover:text-ink",
                variant === "folder" && selected && "bg-accent-strong font-semibold text-white",
                variant === "underline" &&
                  "-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 py-2.5 text-xs pointer-coarse:min-h-11 font-bold tracking-wide whitespace-nowrap uppercase transition-colors focus-visible:outline-2",
                variant === "underline" && !selected && "border-transparent text-ink-faint hover:text-ink",
                // Both tones use the blue underline of the Purchase module.
                variant === "underline" && selected && "border-accent-strong text-accent-strong dark:border-accent dark:text-accent",
              )}
            >
              {tab.label}
              {tab.badge !== undefined && (
                <span
                  className={cn(
                    "rounded px-1.5 text-[11px]",
                    selected ? "bg-accent-soft text-accent-strong dark:text-accent" : "bg-control text-ink-muted",
                  )}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id={panelId} aria-labelledby={tabId(value)} className={panelClassName}>
        {children}
      </div>
    </>
  );
}
