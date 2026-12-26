"use client";

import { ChevronDown, Eye, EyeOff, X } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { cn } from "@/lib/cn";
import { NativeDateInput } from "@/components/ui/date-input";
import { plainNumber } from "@/lib/form-check";
import { SearchSelect, type SearchSelectProps } from "@/components/ui/search-select";

/** Purchase-style control: white, bordered, blue ring on focus. */
export const CONTROL =
  "w-full rounded border border-line-strong bg-surface px-2.5 text-[13px] text-ink placeholder:text-ink-faint transition-colors focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent disabled:cursor-not-allowed disabled:bg-control disabled:text-ink-faint";

const INVALID = "border-danger focus:border-danger focus:ring-danger";

interface FieldShellProps {
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  className?: string;
  /** What the field holds now: a "fill this in" message goes away as soon as it changes. */
  value?: unknown;
  children: (ids: { id: string; describedBy?: string; invalid: boolean }) => ReactNode;
}

type FormControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** Why the browser refused a field when the form was sent, in our own words. */
function refusal(el: FormControl, label: string): string {
  if (el.validity.valueMissing || el.validity.customError) return `${label} is required`;
  if (el.validity.patternMismatch && el.title) return el.title;
  return el.validationMessage;
}

/** The red star of a mandatory field or table column. */
export function RequiredMark() {
  return (
    <span className="ml-0.5 text-danger" aria-hidden="true">
      *
    </span>
  );
}

/** Explains the star at the top of a page form. */
export function RequiredNote() {
  return (
    <p className="text-xs text-ink-faint">
      Fields marked <span className="font-semibold text-danger">*</span> must be filled in.
    </p>
  );
}

function FieldShell({ label, required, error: givenError, hint, className, value, children }: FieldShellProps) {
  const id = useId();
  const messageId = `${id}-message`;
  const [refused, setRefused] = useState<{ value: unknown; message: string } | null>(null);
  const error = givenError ?? (refused && refused.value === value ? refused.message : undefined);
  return (
    <div
      className={cn("flex flex-col gap-1", className)}
      // The message is shown under the field instead of in the browser's own bubble.
      onInvalidCapture={(event) => {
        const el = event.target as FormControl;
        event.preventDefault();
        setRefused({ value, message: refusal(el, label) });
        if (el.form?.querySelector(":is(input, select, textarea):invalid") === el) el.focus();
      }}
    >
      <label htmlFor={id} className="text-xs font-semibold text-ink-muted">
        {label}
        {required && <RequiredMark />}
      </label>
      {children({ id, describedBy: error || hint ? messageId : undefined, invalid: !!error })}
      {error ? (
        <p id={messageId} className="text-xs text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={messageId} className="text-xs text-ink-faint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

type Common = { label: string; error?: string; hint?: string; className?: string };

/** A password with an eye button that shows what is typed. Edge's own eye is hidden, so there is only one. */
function PasswordInput({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeOff : Eye;
  const label = shown ? "Hide password" : "Show password";
  return (
    <span className="relative block">
      <input {...props} type={shown ? "text" : "password"} autoCapitalize="none" autoCorrect="off" spellCheck={false} className={cn(className, "[&::-ms-reveal]:hidden")} />
      <button type="button" aria-label={label} title={label} onClick={() => setShown(!shown)} className="absolute inset-y-0 right-0 grid w-10 cursor-pointer place-items-center rounded text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2">
        <Icon aria-hidden="true" className="size-4" />
      </button>
    </span>
  );
}

export function TextField({
  label,
  error,
  hint,
  className,
  required,
  ...props
}: Common & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <FieldShell label={label} required={required} error={error} hint={hint} className={className} value={props.value}>
      {({ id, describedBy, invalid }) =>
        props.type === "date" || props.type === "datetime-local" ? (
          // Dates always read DD/MM/YYYY, whatever the browser's language.
          <NativeDateInput
            id={id}
            required={required}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            {...props}
            type={props.type as "date" | "datetime-local"}
            className={cn(CONTROL, "h-9 w-full", invalid && INVALID)}
          />
        ) : props.type === "password" ? (
          <PasswordInput id={id} required={required} aria-invalid={invalid || undefined} aria-describedby={describedBy} {...props} className={cn(CONTROL, "h-9 w-full pr-10", invalid && INVALID)} />
        ) : (
          <input
            id={id}
            required={required}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            className={cn(CONTROL, "h-9", invalid && INVALID)}
            {...props}
            onChange={(event) => {
              // "1,50,000" and Bangla digits are numbers too.
              if (props.inputMode === "decimal" || props.inputMode === "numeric") event.target.value = plainNumber(event.target.value);
              props.onChange?.(event);
            }}
          />
        )
      }
    </FieldShell>
  );
}

export function TextAreaField({
  label,
  error,
  hint,
  className,
  required,
  ...props
}: Common & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <FieldShell label={label} required={required} error={error} hint={hint} className={className} value={props.value}>
      {({ id, describedBy, invalid }) => (
        <textarea
          id={id}
          required={required}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className={cn(CONTROL, "min-h-16 py-1.5", invalid && INVALID)}
          {...props}
        />
      )}
    </FieldShell>
  );
}

export function SelectField({
  label,
  error,
  hint,
  className,
  required,
  options,
  ...props
}: Common &
  SelectHTMLAttributes<HTMLSelectElement> & { options: readonly { value: string; label: string }[] }) {
  return (
    <FieldShell label={label} required={required} error={error} hint={hint} className={className} value={props.value}>
      {({ id, describedBy, invalid }) => (
        <select
          id={id}
          required={required}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className={cn(CONTROL, "h-9", invalid && INVALID)}
          {...props}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}
    </FieldShell>
  );
}

/** SelectField that can be typed into to narrow its options (see SearchSelect). */
export function SearchSelectField({
  label,
  error,
  hint,
  className,
  required,
  ...props
}: Common & Omit<SearchSelectProps, "id" | "aria-invalid" | "aria-describedby">) {
  return (
    <FieldShell label={label} required={required} error={error} hint={hint} className={className} value={props.value}>
      {({ id, describedBy, invalid }) => (
        <SearchSelect id={id} required={required} aria-invalid={invalid || undefined} aria-describedby={describedBy} placeholder={false} {...props} />
      )}
    </FieldShell>
  );
}

/**
 * Several values from a short list (Managerium's chip select): the chosen ones
 * show as chips, each removable; the dropdown lists every option with a checkbox.
 * Empty = no filter ("All").
 */
export function MultiSelectField({
  label,
  hint,
  className,
  options,
  value,
  onChange,
  placeholder = "All",
}: {
  label: string;
  hint?: string;
  className?: string;
  options: readonly { value: string; label: string }[];
  value: readonly string[];
  onChange: (value: string[]) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const chosen = options.filter((option) => value.includes(option.value));

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  // Keep the options' order, whatever order they were picked in.
  const toggle = (picked: string) =>
    onChange(options.map((option) => option.value).filter((v) => (v === picked ? !value.includes(v) : value.includes(v))));

  return (
    <FieldShell label={label} hint={hint} className={className}>
      {({ id, describedBy }) => (
        <div
          ref={rootRef}
          className="relative"
          onKeyDown={(event) => {
            if (event.key === "Escape" && open) {
              event.stopPropagation();
              setOpen(false);
            }
          }}
        >
          <div className={cn(CONTROL, "flex min-h-9 items-center gap-1 py-0.5 pr-1", open && "border-accent ring-1 ring-accent")}>
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
              {chosen.length === 0 ? (
                <span className="text-ink-faint">{placeholder}</span>
              ) : (
                chosen.map((option) => (
                  <span key={option.value} className="inline-flex items-center rounded border border-line bg-control pl-1.5 text-[11px] font-medium text-ink">
                    {option.label}
                    <button
                      type="button"
                      aria-label={`Remove ${option.label}`}
                      onClick={() => toggle(option.value)}
                      className="-my-1 inline-flex size-6 items-center justify-center rounded text-ink-muted hover:text-danger focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:outline-none"
                    >
                      <X aria-hidden="true" className="size-3" />
                    </button>
                  </span>
                ))
              )}
            </div>
            {chosen.length > 0 && (
              <button
                type="button"
                aria-label={`Clear ${label}`}
                onClick={() => onChange([])}
                className="inline-flex size-6 shrink-0 items-center justify-center rounded text-ink-faint hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:outline-none"
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            )}
            <button
              id={id}
              type="button"
              aria-haspopup="listbox"
              aria-expanded={open}
              aria-controls={listId}
              aria-describedby={describedBy}
              aria-label={`${label}: ${chosen.length ? chosen.map((option) => option.label).join(", ") : placeholder}`}
              onClick={() => setOpen((was) => !was)}
              className="inline-flex size-6 shrink-0 items-center justify-center rounded text-ink-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:outline-none"
            >
              <ChevronDown aria-hidden="true" className={cn("size-4 transition-transform", open && "rotate-180")} />
            </button>
          </div>
          {open && (
            <ul
              id={listId}
              role="listbox"
              aria-multiselectable="true"
              aria-label={label}
              className="absolute top-full right-0 left-0 z-30 mt-1 max-h-64 overflow-y-auto rounded border border-line bg-surface py-1 shadow-xs"
            >
              {options.map((option) => {
                const selected = value.includes(option.value);
                return (
                  <li key={option.value} role="option" aria-selected={selected}>
                    <label className="flex min-h-8 cursor-pointer items-center gap-2 px-2.5 text-[12px] text-ink hover:bg-canvas">
                      <Checkbox tone="accent" checked={selected} onChange={() => toggle(option.value)} />
                      {option.label}
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </FieldShell>
  );
}

/** Bare checkbox, for grids and list selection. */
export function Checkbox({
  className,
  tone = "default",
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  /** "accent" draws the checkbox in blue, for checklist grids. */
  tone?: "default" | "accent";
}) {
  return (
    <input
      type="checkbox"
      className={cn(
        "cursor-pointer rounded disabled:cursor-not-allowed disabled:opacity-60",
        tone === "accent" ? "size-4 accent-(--accent-strong)" : "size-3.5 accent-(--primary)",
        className,
      )}
      {...props}
    />
  );
}

/** ERPNext "Check" field: checkbox with its label on the right. */
export function CheckboxField({
  label,
  hint,
  className,
  ...props
}: { label: string; hint?: string; className?: string } & Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const id = useId();
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <label htmlFor={id} className="inline-flex items-center gap-2 text-sm text-ink">
        <Checkbox id={id} aria-describedby={hint ? `${id}-hint` : undefined} {...props} />
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-ink-faint">
          {hint}
        </p>
      )}
    </div>
  );
}

/** Read-only value laid out like a field (for read-only forms and detail panes). */
export function ReadOnlyField({ label, value, className }: { label: string; value: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <span className="text-xs text-ink-muted">{label}</span>
      <span className="min-h-7 py-1 text-sm whitespace-pre-line text-ink">{value || "—"}</span>
    </div>
  );
}
