"use client";

import { House, Stamp } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef, useState, type FocusEvent, type PointerEvent, type ReactNode } from "react";
import { useSession } from "@/lib/auth/session";
import { businessInfo } from "@/lib/business";
import { cn } from "@/lib/cn";
import { findWorkspace, isPageActive, SETUP_WORKSPACES } from "@/lib/navigation/registry";
import type { NavCard, Workspace } from "@/lib/navigation/types";

const CLOSE_DELAY = 150;
const EDGE = 8;

/**
 * The sidebar shrunk to its icons. Pointing at an icon, clicking it or pressing Enter on it
 * opens the module's pages beside it, so every page stays reachable without widening the menu.
 */
export function SidebarRail() {
  const pathname = usePathname();
  const { workspaces: visible, business, can } = useSession();
  const [openId, setOpenId] = useState<string | null>(null);
  const current = findWorkspace(pathname);
  const modules = visible.filter((w) => !SETUP_WORKSPACES.has(w.id));
  const setup = visible.filter((w) => SETUP_WORKSPACES.has(w.id));

  const item = (id: string) => ({ open: openId === id, onOpen: () => setOpenId(id), onClose: () => setOpenId((now) => (now === id ? null : now)) });
  const renderModule = (w: Workspace) => <RailModule key={w.id} workspace={w} active={current?.id === w.id} pathname={pathname} {...item(w.id)} />;

  return (
    <nav aria-label="Modules" className="flex flex-col items-center gap-1 py-2.5">
      <RailItem label="Dashboard" icon={<House />} active={pathname === "/"} href="/" {...item("home")} />
      {can("gifts:view") && <RailItem label="Approvals" icon={<Stamp />} active={pathname === "/approvals"} href="/approvals" {...item("approvals")} />}
      <Divider label={businessInfo(business).label} />
      {modules.map(renderModule)}
      {setup.length > 0 && <Divider label="Setup" />}
      {setup.map(renderModule)}
    </nav>
  );
}

const Divider = ({ label }: { label: string }) => <div role="separator" aria-label={label} className="my-1.5 h-px w-8 bg-line" />;

interface ItemState {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
}

function RailModule({ workspace: w, active, pathname, ...state }: { workspace: Workspace; active: boolean; pathname: string } & ItemState) {
  const Icon = w.icon;
  if (w.status === "planned") return <RailItem label={`${w.label} (coming soon)`} icon={<Icon />} active={false} disabled {...state} />;
  const cards: readonly NavCard[] = w.sidebarLinks ? [{ label: "", links: w.sidebarLinks }] : (w.cards ?? []);
  if (cards.length === 0) return <RailItem label={w.label} icon={<Icon />} active={active} href={w.href} {...state} />;
  return (
    <RailItem label={w.label} icon={<Icon />} active={active} {...state}>
      {cards.map((card) => (
        <div key={card.label} className="flex flex-col">
          {cards.length > 1 && card.label && <p className="px-2.5 pt-2 pb-0.5 text-xs font-semibold text-ink-faint">{card.label}</p>}
          {card.links.map((link) => {
            const here = isPageActive(pathname, link.href, link.exact);
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={here ? "page" : undefined}
                onClick={state.onClose}
                className={cn("flex min-h-8 items-center rounded-md px-2.5 py-1 text-[13.5px] focus-visible:outline-2", here ? "bg-accent-soft font-semibold text-accent-strong dark:text-accent" : "text-ink-muted hover:bg-control hover:text-ink")}
              >
                {link.label}
              </Link>
            );
          })}
        </div>
      ))}
    </RailItem>
  );
}

/** One icon: a link with a name label, or (with `children`) a button that opens a panel of pages. */
function RailItem({ label, icon, active, href, disabled, open, onOpen, onClose, children }: { label: string; icon: ReactNode; active: boolean; href?: string; disabled?: boolean; children?: ReactNode } & ItemState) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLAnchorElement & HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  // Fixed to the window, so the scrolling menu does not cut the panel off.
  useLayoutEffect(() => {
    if (!open || !panel.current || !trigger.current) return;
    const at = trigger.current.getBoundingClientRect();
    const height = panel.current.offsetHeight;
    const top = children ? at.top : at.top + (at.height - height) / 2;
    panel.current.style.left = `${at.right + EDGE}px`;
    panel.current.style.top = `${Math.max(EDGE, Math.min(top, window.innerHeight - height - EDGE))}px`;
  }, [open, children]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (panel.current?.contains(document.activeElement)) trigger.current?.focus();
      onClose();
    };
    const aside = root.current?.closest("aside");
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", onKey);
    aside?.addEventListener("scroll", onClose);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", onKey);
      aside?.removeEventListener("scroll", onClose);
      window.removeEventListener("resize", onClose);
    };
  });

  const shared = {
    ref: trigger,
    "aria-label": label,
    onFocus: () => {
      // The name shows on keyboard focus; a panel of pages waits for Enter.
      if (!children && trigger.current?.matches(":focus-visible")) onOpen();
    },
    className: cn(
      "flex size-10 items-center justify-center rounded-md transition-colors focus-visible:outline-2 [&_svg]:size-5",
      disabled ? "cursor-default text-ink-faint opacity-60" : active ? "nav-current bg-accent-soft text-accent-strong dark:text-accent" : open ? "bg-control text-ink" : "text-ink-muted hover:bg-control hover:text-ink",
    ),
  };

  return (
    <div
      ref={root}
      onPointerEnter={(e: PointerEvent) => {
        if (e.pointerType !== "mouse") return;
        clearTimeout(timer.current);
        onOpen();
      }}
      onPointerLeave={(e: PointerEvent) => {
        if (e.pointerType === "mouse") timer.current = setTimeout(onClose, CLOSE_DELAY);
      }}
      onBlur={(e: FocusEvent) => {
        if (e.relatedTarget && !root.current?.contains(e.relatedTarget as Node)) onClose();
      }}
    >
      {href ? (
        <Link {...shared} href={href} aria-current={active ? "page" : undefined} onClick={onClose}>
          {icon}
        </Link>
      ) : (
        <button {...shared} type="button" aria-disabled={disabled || undefined} aria-expanded={children ? open : undefined} aria-controls={children && open ? id : undefined} onClick={onOpen}>
          {icon}
        </button>
      )}
      {open &&
        (children ? (
          <div ref={panel} id={id} className="fixed z-40 max-h-[calc(100dvh-1rem)] w-60 overflow-y-auto rounded-md border border-line bg-surface p-1.5 shadow-dropdown">
            <p className="border-b border-line px-2.5 pt-1 pb-2 text-sm font-semibold text-ink">{label}</p>
            <div className="pt-1">{children}</div>
          </div>
        ) : (
          <div ref={panel} aria-hidden="true" className="pointer-events-none fixed z-40 rounded-md bg-ink px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-canvas shadow-dropdown">
            {label}
          </div>
        ))}
    </div>
  );
}
