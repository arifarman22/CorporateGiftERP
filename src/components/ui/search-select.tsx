"use client";

import { Check, ChevronDown } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type FocusEvent,
  type SelectHTMLAttributes,
} from "react";
import { twMerge } from "tailwind-merge";
import { cn } from "@/lib/cn";

export type SearchSelectOption = string | { value: string; label: string };

/** Options rendered at first and added each time the list is scrolled near its end. */
const PAGE = 50;
const LIST_MAX_HEIGHT = 256;

export type SearchSelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, "value" | "onChange" | "children"> & {
  value?: string | number | readonly string[];
  /** Called like a native select's onChange: read `e.target.value`. */
  onChange?: (event: ChangeEvent<HTMLSelectElement>) => void;
  options: readonly SearchSelectOption[];
  /** Label of the empty choice ("" value) listed first; false lists none. */
  placeholder?: string | false;
  /** Classes of the text box (the outer className sizes the control). */
  inputClassName?: string;
};

const BASE_INPUT =
  "h-9 w-full rounded border border-line-strong bg-surface pr-7 pl-2.5 text-[13px] text-ink " +
  "placeholder:text-ink-faint transition-colors " +
  "focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent " +
  "disabled:cursor-not-allowed disabled:bg-control disabled:text-ink-faint " +
  "aria-[invalid=true]:border-danger aria-[invalid=true]:focus:ring-danger/20";

/**
 * Drop-in for a native <select> that can be typed into: the list narrows to the
 * options containing what was typed, and long lists load more as they scroll.
 * The list is a manual popover (top layer), so table overflow and modal
 * <dialog>s do not clip or block it.
 */
export function SearchSelect({
  value,
  onChange,
  options,
  placeholder = "Select…",
  className,
  inputClassName,
  disabled,
  id: idProp,
  name,
  required,
  title,
  autoFocus,
  onBlur,
  "aria-label": ariaLabel,
  "aria-invalid": ariaInvalid,
  "aria-describedby": ariaDescribedBy,
}: SearchSelectProps) {
  const autoId = useId();
  const id = idProp ?? autoId;
  const listId = `${id}-listbox`;
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [limit, setLimit] = useState(PAGE);
  const [position, setPosition] = useState<CSSProperties>({});

  const current = value == null ? "" : String(value);
  const all = useMemo(() => {
    const normal = options.map((o) => (typeof o === "string" ? { value: o, label: o } : o));
    return placeholder === false ? normal : [{ value: "", label: placeholder }, ...normal];
  }, [options, placeholder]);
  const selectedLabel = current ? (all.find((o) => o.value === current)?.label ?? "") : "";
  // A closed, empty box says what empty means ("All customers"), also when that choice comes with the options.
  const emptyLabel = all.find((o) => o.value === "")?.label ?? "";

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle ? all.filter((o) => o.value !== "" && o.label.toLowerCase().includes(needle)) : all;
  }, [all, query]);
  const shown = matches.slice(0, limit);

  const place = useCallback(() => {
    const box = input.current?.getBoundingClientRect();
    if (!box) return;
    const below = window.innerHeight - box.bottom;
    const up = below < Math.min(LIST_MAX_HEIGHT, 160) && box.top > below;
    setPosition({
      position: "fixed",
      left: box.left,
      width: Math.max(box.width, 160),
      top: up ? "auto" : box.bottom + 2,
      bottom: up ? window.innerHeight - box.top + 2 : "auto",
      right: "auto",
      maxHeight: Math.max(Math.min(LIST_MAX_HEIGHT, (up ? box.top : below) - 8), 120),
    });
  }, []);

  // Show / hide the popover with the open state, and follow the box while scrolling.
  useLayoutEffect(() => {
    const el = list.current;
    if (!el || typeof el.showPopover !== "function") return;
    if (open) {
      place();
      if (!el.matches(":popover-open")) el.showPopover();
      const follow = () => place();
      window.addEventListener("resize", follow);
      window.addEventListener("scroll", follow, true);
      return () => {
        window.removeEventListener("resize", follow);
        window.removeEventListener("scroll", follow, true);
      };
    }
    if (el.matches(":popover-open")) el.hidePopover();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!root.current?.contains(target) && !list.current?.contains(target)) closeList();
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  });

  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  // The text box is not the value, so `required` is checked against the choice.
  useEffect(() => {
    input.current?.setCustomValidity(required && !current ? "Choose a value" : "");
  }, [required, current]);

  function openList() {
    if (disabled || open) return;
    const index = all.findIndex((o) => o.value === current);
    setLimit(Math.max(PAGE, Math.ceil((index + 1) / PAGE) * PAGE));
    setActive(Math.max(index, 0));
    setOpen(true);
  }

  function closeList() {
    setOpen(false);
    setQuery("");
  }

  function pick(next: string) {
    closeList();
    if (next !== current) onChange?.({ target: { value: next, name }, currentTarget: { value: next, name } } as unknown as ChangeEvent<HTMLSelectElement>);
  }

  function changeQuery(next: string) {
    setQuery(next);
    setActive(0);
    setLimit(PAGE);
    if (!open) setOpen(true);
  }

  function move(step: number) {
    if (!matches.length) return;
    const next = (active + step + matches.length) % matches.length;
    if (next >= limit) setLimit(Math.ceil((next + 1) / PAGE) * PAGE);
    setActive(next);
  }

  return (
    <div ref={root} className={twMerge("relative w-full", className)}>
      <input
        ref={input}
        id={id}
        name={name}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && shown[active] ? `${id}-opt-${active}` : undefined}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        aria-required={required || undefined}
        autoComplete="off"
        autoFocus={autoFocus}
        disabled={disabled}
        title={title ?? (selectedLabel || undefined)}
        placeholder={open ? selectedLabel || emptyLabel || "Search…" : emptyLabel}
        value={open ? query : selectedLabel}
        className={twMerge(BASE_INPUT, inputClassName)}
        onFocus={openList}
        onClick={openList}
        onBlur={(event) => onBlur?.(event as unknown as FocusEvent<HTMLSelectElement>)}
        onChange={(event) => changeQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (!open) return openList();
            move(event.key === "ArrowDown" ? 1 : -1);
          } else if (event.key === "Enter") {
            if (!open) return;
            event.preventDefault();
            const option = matches[active];
            if (option) pick(option.value);
          } else if (event.key === "Escape") {
            if (open) {
              event.preventDefault();
              event.stopPropagation();
              closeList();
            }
          } else if (event.key === "Tab") {
            closeList();
          }
        }}
      />
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute top-1/2 right-2 size-3.5 -translate-y-1/2 text-ink-faint" />
      <ul
        ref={list}
        id={listId}
        role="listbox"
        popover="manual"
        aria-label={ariaLabel}
        style={position}
        className="m-0 overflow-y-auto rounded-md border border-line bg-surface p-1 text-[13px] text-ink shadow-lg"
        // Inside a <label>, a click here would otherwise reach the input and reopen the list.
        onClick={(event) => event.preventDefault()}
        onScroll={(event) => {
          const el = event.currentTarget;
          if (limit < matches.length && el.scrollTop + el.clientHeight >= el.scrollHeight - 48) setLimit((n) => n + PAGE);
        }}
      >
        {open &&
          (shown.length === 0 ? (
            <li className="px-2 py-1.5 text-ink-faint">No match.</li>
          ) : (
            shown.map((option, index) => {
              const selected = option.value === current;
              return (
                <li
                  key={`${option.value}-${index}`}
                  id={`${id}-opt-${index}`}
                  data-index={index}
                  role="option"
                  aria-selected={selected}
                  className={cn(
                    "flex min-h-8 cursor-pointer items-center gap-2 rounded px-2 py-1",
                    index === active && "bg-control",
                    option.value === "" && "text-ink-muted",
                    selected && "font-semibold",
                  )}
                  onMouseEnter={() => setActive(index)}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    pick(option.value);
                  }}
                >
                  <span className="min-w-0 flex-1 truncate">{option.label}</span>
                  {selected && <Check aria-hidden="true" className="size-3.5 shrink-0 text-accent-strong dark:text-accent" />}
                </li>
              );
            })
          ))}
        {open && shown.length < matches.length && (
          <li aria-hidden="true" className="px-2 py-1 text-center text-xs text-ink-faint">
            Showing {shown.length} of {matches.length}, scroll for more
          </li>
        )}
      </ul>
    </div>
  );
}
