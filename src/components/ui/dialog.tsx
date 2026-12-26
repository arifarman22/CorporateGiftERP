"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, type FormEvent, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Button } from "./button";

export interface DialogProps {
  open: boolean;
  title?: string;
  description?: ReactNode;
  onClose?: () => void;
  onOpenChange?: (open: boolean) => void;
  children?: ReactNode;
  footer?: ReactNode;
  /** When set, the dialog body is a form and the footer's submit button triggers this. */
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
  /** "2xl" fits wide entry forms (iBOS-style item grids). */
  size?: "md" | "lg" | "xl" | "2xl";
  className?: string;
  /** Extra classes for the title (e.g. a larger title on report-style dialogs). */
  titleClassName?: string;
}

/**
 * ERPNext-style modal built on the native <dialog> element: focus trapping,
 * Escape to close and inert background come from the browser.
 * Supports both props-based usage (<Dialog open title="..." onClose={...}>)
 * and composable compound subcomponents (<DialogContent>, <DialogHeader>, etc.).
 */
export function Dialog({
  open,
  title,
  description,
  onClose,
  onOpenChange,
  children,
  footer,
  onSubmit,
  size = "md",
  className,
  titleClassName,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  const handleClose = () => {
    onClose?.();
    onOpenChange?.(false);
  };

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else {
      if (dialog.open) dialog.close();
    }
    // Next.js keeps a page you navigate away from mounted but hidden (<Activity>).
    // A modal left open there would make the whole app inert, so close it when
    // effects clean up; it reopens if the page is shown again with `open` still set.
    return () => {
      if (dialog.open) dialog.close();
    };
  }, [open]);

  const isComposable = !title;

  const standardBody = (
    <>
      <div className="flex shrink-0 items-center gap-3 border-b border-line bg-canvas py-2.5 pr-2 pl-4 sm:px-5 sm:py-3">
        <div className="flex flex-1 flex-col gap-0.5">
          {title && (
            <h2 id={titleId} className={cn("text-sm font-bold tracking-tight text-ink", titleClassName)}>
              {title}
            </h2>
          )}
          {description && <div className="text-[12px] text-ink-faint">{description}</div>}
        </div>
        <Button variant="ghost" size="icon" aria-label="Close" onClick={handleClose}>
          <X className="size-4" />
        </Button>
      </div>
      {/* Only this part scrolls, so the buttons below it are always on the screen. */}
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">{children}</div>
      {footer && <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-line bg-canvas px-4 py-3 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5 max-sm:[&>button]:min-h-11 max-sm:[&>button]:flex-1">
          {onSubmit && (
            <p className="mr-auto hidden self-center text-xs text-ink-faint group-has-[:required,[aria-required=true]]/form:block">
              <span className="font-semibold text-danger">*</span> must be filled in
            </p>
          )}
          {footer}
        </div>}
    </>
  );

  const composableBody = (
    <div className="relative max-h-[85vh] overflow-y-auto overscroll-contain max-sm:max-h-[calc(100dvh-3rem)]">
      <button
        type="button"
        onClick={handleClose}
        aria-label="Close"
        className="absolute top-2 right-2 z-10 flex size-11 items-center justify-center rounded text-ink-muted focus-visible:outline-2 sm:top-3 sm:right-3 sm:size-8 transition-colors hover:bg-control hover:text-ink"
      >
        <X className="size-4" />
      </button>
      {children}
    </div>
  );

  const column = "flex max-h-[calc(100dvh-2rem)] flex-col";
  const content = isComposable ? composableBody : standardBody;

  return (
    <dialog
      ref={ref}
      aria-labelledby={title ? titleId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        handleClose();
      }}
      className={cn(
        // The body scrolls, not the <dialog> itself (avoids a second scrollbar).
        "m-auto max-h-none w-[calc(100%-2rem)] overflow-hidden rounded-lg max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0 max-sm:open:animate-[sheetUp_220ms_cubic-bezier(0.32,0.72,0,1)] border border-line bg-surface p-0 text-ink shadow-dropdown backdrop:bg-slate-900/50",
        size === "2xl" ? "max-w-7xl" : size === "xl" ? "max-w-5xl" : size === "lg" ? "max-w-2xl" : "max-w-lg",
        className,
      )}
    >
      {open &&
        (onSubmit ? (
          <form
            className={cn("group/form", !isComposable && column)}
            onSubmit={(event) => {
              event.preventDefault();
              // A dialog opened from another form (through a portal) must not send that form too.
              event.stopPropagation();
              onSubmit(event);
            }}
          >
            {content}
          </form>
        ) : isComposable ? (
          content
        ) : (
          <div className={column}>{content}</div>
        ))}
    </dialog>
  );
}

export function DialogContent({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) {
  return <div className={cn("p-6", className)}>{children}</div>;
}

export function DialogHeader({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) {
  return <div className={cn("mb-4 flex flex-col gap-1 pr-6", className)}>{children}</div>;
}

export function DialogTitle({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) {
  return <h2 className={cn("text-lg font-semibold text-ink leading-tight", className)}>{children}</h2>;
}

export function DialogDescription({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) {
  return <div className={cn("text-xs text-ink-muted leading-relaxed", className)}>{children}</div>;
}

export function DialogFooter({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) {
  return <div className={cn("mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3", className)}>{children}</div>;
}

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
  /** Confirm button style: "danger" (default) for destructive actions, "accent" otherwise. */
  tone?: "danger" | "accent";
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Delete",
  busy,
  onConfirm,
  onClose,
  tone = "danger",
}: ConfirmDialogProps) {
  return (
    <Dialog
      open={open}
      title={title}
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant={tone} onClick={onConfirm} loading={busy}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-sm text-ink-muted">{message}</div>
    </Dialog>
  );
}
