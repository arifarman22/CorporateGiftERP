"use client";

import { Menu, Search } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/cn";
import { Breadcrumbs } from "./breadcrumbs";
import { BusinessSwitcher } from "./business-switcher";
import { NotificationBell } from "./notification-bell";
import { UserMenu } from "./user-menu";

interface NavbarProps {
  /** The sidebar shows icons only (wide screens). */
  collapsed: boolean;
  drawerOpen: boolean;
  onToggleSidebar: () => void;
  onToggleDrawer: () => void;
  onOpenSearch: () => void;
}

const MENU_BUTTON = "size-10 items-center justify-center rounded-md text-ink-muted hover:bg-control hover:text-ink focus-visible:outline-2";

/** Top bar: menu toggle, brand, breadcrumbs, search, the business menu and the user menu. */
export function Navbar({ collapsed, drawerOpen, onToggleSidebar, onToggleDrawer, onOpenSearch }: NavbarProps) {
  return (
    <header className="flex h-14 items-center gap-2 border-b border-line bg-surface px-2 sm:px-4">
      {/* Phones open the menu over the page; wide screens shrink it to icons. */}
      <button type="button" onClick={onToggleDrawer} aria-label="Open menu" aria-expanded={drawerOpen} className={cn(MENU_BUTTON, "flex lg:hidden")}>
        <Menu className="size-5" />
      </button>
      <button
        type="button"
        onClick={onToggleSidebar}
        aria-label={collapsed ? "Expand menu" : "Shrink menu to icons"}
        title={`${collapsed ? "Expand menu" : "Shrink menu to icons"} (Ctrl B)`}
        aria-expanded={!collapsed}
        className={cn(MENU_BUTTON, "hidden lg:flex")}
      >
        <Menu className="size-5" />
      </button>
      <Link href="/" className="flex shrink-0 items-center gap-2 rounded-md px-1 focus-visible:outline-2">
        <span aria-hidden="true" className="flex size-7 items-center justify-center rounded-md bg-primary text-[11px] font-bold text-primary-fg">
          PL
        </span>
        <span className="hidden text-[15px] font-semibold tracking-tight text-ink sm:inline">Pharma Logics</span>
      </Link>
      <div className="hidden min-w-0 flex-1 md:block">
        <Suspense fallback={null}>
          <Breadcrumbs />
        </Suspense>
      </div>
      <div className="flex-1 md:hidden" />
      <button
        type="button"
        onClick={onOpenSearch}
        aria-label="Search pages"
        className={cn(
          "flex h-9 items-center gap-2 rounded-md border border-line bg-control px-2.5 text-[13px] text-ink-faint hover:text-ink-muted focus-visible:outline-2",
          "w-10 justify-center sm:w-56 sm:justify-start",
        )}
      >
        <Search className="size-4 shrink-0" />
        <span className="hidden flex-1 text-left sm:inline">Search…</span>
        <span className="hidden sm:inline">
          <Kbd>Ctrl K</Kbd>
        </span>
      </button>
      <BusinessSwitcher />
      <NotificationBell />
      <UserMenu />
    </header>
  );
}
