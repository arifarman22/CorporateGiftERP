"use client";

import { ChevronRight, House, Stamp } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useSession } from "@/lib/auth/session";
import { findWorkspace, SETUP_WORKSPACES, workspaces as allWorkspaces } from "@/lib/navigation/registry";
import type { NavLink, Workspace } from "@/lib/navigation/types";

const isWithin = (pathname: string | null, href: string) => pathname === href || !!pathname?.startsWith(`${href}/`);
const isPageActive = (pathname: string | null, href: string, exact = false) =>
  exact || allWorkspaces.some((workspace) => workspace.href === href) ? pathname === href : isWithin(pathname, href);

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  return <SidebarNav pathname={usePathname()} onNavigate={onNavigate} />;
}

/**
 * Three-level menu: module (icon) › group (● bullet) › page (○ bullet). Only modules and
 * pages the user may open are listed; planned business modules show as "Soon".
 */
export function SidebarNav({ pathname, onNavigate }: { pathname: string | null; onNavigate?: () => void }) {
  const current = pathname === null ? undefined : findWorkspace(pathname);
  const { workspaces: visible, can } = useSession();
  const setup = visible.filter((w) => SETUP_WORKSPACES.has(w.id));
  const active = visible.filter((w) => !SETUP_WORKSPACES.has(w.id) && w.status === "active");
  const planned = visible.filter((w) => w.status === "planned");

  return (
    <nav aria-label="Modules" className="flex flex-col bg-surface px-2 py-2.5 text-[13.5px]">
      <TopLink href="/" label="Dashboard" icon={<House />} active={pathname === "/"} onNavigate={onNavigate} />
      {can("gifts:view") && <TopLink href="/approvals" label="Approvals" icon={<Stamp />} active={pathname === "/approvals"} onNavigate={onNavigate} />}

      <SectionLabel>Corporate Gifts</SectionLabel>
      <ul className="flex flex-col gap-0.5">
        {active.map((workspace) => (
          <WorkspaceItem key={workspace.id} workspace={workspace} active={current?.id === workspace.id} pathname={pathname} onNavigate={onNavigate} />
        ))}
      </ul>

      {setup.length > 0 && (
        <>
          <SectionLabel>Setup</SectionLabel>
          <ul className="flex flex-col gap-0.5">
            {setup.map((workspace) => (
              <WorkspaceItem key={workspace.id} workspace={workspace} active={current?.id === workspace.id} pathname={pathname} onNavigate={onNavigate} />
            ))}
          </ul>
        </>
      )}

      {planned.length > 0 && (
        <>
          <SectionLabel>Later releases</SectionLabel>
          <ul className="flex flex-col gap-0.5">
            {planned.map((workspace) => (
              <WorkspaceItem key={workspace.id} workspace={workspace} active={false} pathname={pathname} onNavigate={onNavigate} />
            ))}
          </ul>
        </>
      )}
    </nav>
  );
}

function TopLink({ href, label, icon, active, onNavigate }: { href: string; label: string; icon: ReactNode; active: boolean; onNavigate?: () => void }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      onClick={onNavigate}
      className={cn(
        "flex min-h-7.5 items-center gap-2.5 rounded-md px-2 py-1 transition-colors focus-visible:outline-2",
        active ? "nav-current bg-accent-soft font-semibold text-accent-strong dark:text-accent" : "text-ink-muted hover:bg-control hover:text-ink",
      )}
    >
      <IconTile active={active}>{icon}</IconTile>
      <span className="leading-tight break-words">{label}</span>
    </Link>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <p className="mt-3.5 mb-1 flex items-center gap-2 px-2 text-[11.5px] font-semibold text-ink-faint">
      {children}
      <span aria-hidden="true" className="h-px flex-1 bg-line" />
    </p>
  );
}

/** One module in the sidebar: a link, or a collapsible list of its groups and pages. */
function WorkspaceItem({ workspace, active, pathname, onNavigate }: { workspace: Workspace; active: boolean; pathname: string | null; onNavigate?: () => void }) {
  const Icon = workspace.icon;
  if (workspace.status === "planned") {
    return (
      <li>
        <span aria-disabled="true" title={`${workspace.label} is coming soon`} className="flex min-h-7.5 py-1 cursor-default items-center gap-2 rounded-md px-1.5 text-ink-faint">
          <IconTile muted>
            <Icon />
          </IconTile>
          <span className="flex-1 leading-tight break-words">{workspace.label}</span>
          <span className="rounded-full border border-line px-1.5 text-[10.5px] font-semibold tracking-wide uppercase">Soon</span>
        </span>
      </li>
    );
  }

  const cards = workspace.cards ?? [];
  // Flat page lists (Sales) and unnamed cards sit directly under the module.
  const flat: readonly NavLink[] | null = workspace.sidebarLinks ?? null;
  if (cards.length === 0 && (!flat || flat.length === 0)) {
    const external = workspace.href.startsWith("http");
    return (
      <li>
        <Link
          href={workspace.href}
          target={external ? "_blank" : undefined}
          rel={external ? "noopener noreferrer" : undefined}
          onClick={onNavigate}
          className={cn(
            "flex min-h-7.5 py-1 w-full items-center gap-2.5 rounded-md px-2 transition-colors focus-visible:outline-2",
            active ? "text-ink" : "text-ink-muted hover:bg-control hover:text-ink",
          )}
        >
          <IconTile active={active}>
            <Icon />
          </IconTile>
          <span className={cn("flex-1 text-left leading-tight break-words", active ? "font-semibold text-ink" : "font-medium")}>{workspace.label}</span>
          <Chevron open={false} />
        </Link>
      </li>
    );
  }
  return (
    <li>
      <Collapsible
        active={active}
        trigger={(open) => (
          <>
            <IconTile active={active}>
              <Icon />
            </IconTile>
            <span className={cn("flex-1 text-left leading-tight break-words", active ? "font-semibold text-ink" : "font-medium")}>{workspace.label}</span>
            <Chevron open={open} />
          </>
        )}
        triggerClass={cn("min-h-7.5 py-1 gap-2.5 px-2", active ? "text-ink" : "text-ink-muted hover:bg-control hover:text-ink")}
      >
        {/* Guide line runs from the module icon down through its groups. */}
        <ul className="mt-0.5 mb-1 ml-[1.25rem] flex flex-col gap-px border-l border-line pl-1.5">
          {flat
            ? flat.map((link) => <PageLink key={link.href} link={link} pathname={pathname} onNavigate={onNavigate} level={1} />)
            : cards.map((card) =>
                card.label ? (
                  <GroupItem key={card.label} label={card.label} links={card.links} groupHref={card.href} pathname={pathname} onNavigate={onNavigate} />
                ) : (
                  card.links.map((link) => <PageLink key={link.href} link={link} pathname={pathname} onNavigate={onNavigate} level={1} />)
                ),
              )}
        </ul>
      </Collapsible>
    </li>
  );
}

// ─── Building blocks ──────────────────────────────────────────────────────────

function IconTile({ active, muted, children }: { active?: boolean; muted?: boolean; children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-6 shrink-0 items-center justify-center rounded-md border transition-colors [&_svg]:size-3.5",
        active ? "border-accent-line bg-accent-soft text-accent-strong dark:text-accent" : muted ? "border-dashed border-line text-ink-faint" : "border-line bg-canvas text-ink-muted",
      )}
    >
      {children}
    </span>
  );
}

/** Holds a bullet or chevron level with the first line of a label that wraps to two lines. */
function FirstLine({ children }: { children: React.ReactNode }) {
  return (
    <span aria-hidden="true" className="flex h-[1.25em] shrink-0 items-center self-start">
      {children}
    </span>
  );
}

function Chevron({ open }: { open: boolean }) {
  return <ChevronRight aria-hidden="true" className={cn("size-4 shrink-0 text-ink-faint transition-transform duration-150", open && "rotate-90")} />;
}

/**
 * Open/closed state of a collapsible entry. Starts open when it holds the
 * current page and re-opens whenever navigation moves into it.
 */
function useOpenWhenActive(active: boolean) {
  const [open, setOpen] = useState(active);
  const [wasActive, setWasActive] = useState(active);
  if (active !== wasActive) {
    setWasActive(active);
    if (active) setOpen(true);
  }
  return [open, setOpen] as const;
}

function Collapsible({ active, trigger, triggerClass, children }: { active: boolean; trigger: (open: boolean) => ReactNode; triggerClass: string; children: ReactNode }) {
  const [open, setOpen] = useOpenWhenActive(active);
  const id = useId();
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((v) => !v)}
        className={cn("flex w-full items-center rounded-md transition-colors focus-visible:outline-2", triggerClass)}
      >
        {trigger(open)}
      </button>
      {open && <div id={id}>{children}</div>}
    </>
  );
}

/** Second level: a group of pages with a filled bullet. */
function GroupItem({ label, links, groupHref, pathname, onNavigate }: { label: string; links: readonly NavLink[]; groupHref?: string; pathname: string | null; onNavigate?: () => void }) {
  const active = (!!groupHref && isWithin(pathname, groupHref)) || links.some((link) => isPageActive(pathname, link.href, link.exact));
  return (
    <li>
      <Collapsible
        active={active}
        triggerClass={cn("min-h-7 py-1 gap-2 pr-2 pl-1.5 text-[13.5px]", active ? "text-ink" : "text-ink-muted hover:bg-control hover:text-ink")}
        trigger={(open) => (
          <>
            <FirstLine>
              <span aria-hidden="true" className={cn("size-1.5 rounded-full", active ? "bg-accent-strong dark:bg-accent" : "bg-ink-faint")} />
            </FirstLine>
            <span className={cn("flex-1 text-left leading-tight break-words", active && "font-semibold")}>{label}</span>
            <FirstLine>
              <Chevron open={open} />
            </FirstLine>
          </>
        )}
      >
        <ul className="mb-1 ml-[0.6rem] flex flex-col gap-px border-l border-dashed border-line pl-1.5">
          {links.map((link) => (
            <PageLink key={link.href} link={link} pathname={pathname} onNavigate={onNavigate} level={2} />
          ))}
        </ul>
      </Collapsible>
    </li>
  );
}

/** A page: hollow bullet (filled and highlighted when it is the current page). */
function PageLink({ link, pathname, onNavigate, level }: { link: NavLink; pathname: string | null; onNavigate?: () => void; level: 1 | 2 }) {
  const active = isPageActive(pathname, link.href, link.exact);
  return (
    <li>
      <Link
        href={link.href}
        aria-current={active ? "page" : undefined}
        onClick={onNavigate}
        title={link.description}
        className={cn(
          "flex items-center gap-2 rounded-md pr-2 transition-colors focus-visible:outline-2",
          level === 1 ? "min-h-7 py-1 pl-1.5 text-[13.5px]" : "min-h-6.5 py-1 pl-1.5 text-[13px]",
          active ? "nav-current bg-accent-soft font-semibold text-accent-strong dark:text-accent" : "text-ink-muted hover:bg-control hover:text-ink",
        )}
      >
        <FirstLine>
          <span
            aria-hidden="true"
            className={cn(
              "rounded-full border",
              level === 1 ? "size-1.5" : "size-[5px]",
              active ? "border-accent-strong bg-accent-strong dark:border-accent dark:bg-accent" : "border-ink-faint bg-transparent",
            )}
          />
        </FirstLine>
        <span className="leading-tight break-words">{link.label}</span>
      </Link>
    </li>
  );
}
