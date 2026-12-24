"use client";

import { Menu, Search } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/cn";
import { Breadcrumbs } from "./breadcrumbs";
import { BusinessSwitcher } from "./business-switcher";
import { Clock } from "./clock";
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

const MENU_BUTTON = "size-10 items-center justify-center rounded-md text-white/90 hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-white";

/** Top bar: menu toggle, brand, breadcrumbs, search, the business menu and the user menu. */
export function Navbar({ collapsed, drawerOpen, onToggleSidebar, onToggleDrawer, onOpenSearch }: NavbarProps) {
  return (
    <header className="flex h-14 items-center brand-bar gap-2 px-2 sm:px-4">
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
      <Link href="/" className="flex shrink-0 items-center gap-2 rounded-md px-1 focus-visible:outline-2 focus-visible:outline-white">
        <span aria-hidden="true" className="flex size-7 items-center justify-center rounded-md bg-white text-[11px] font-bold text-[#12468a]">
          PL
        </span>
        <span className="hidden text-[15px] font-semibold tracking-tight text-white sm:inline">Pharma Logics</span>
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
          "flex h-9 items-center gap-2 rounded-md border border-white/25 bg-white/10 px-2.5 text-[13px] text-white/85 hover:bg-white/20 hover:text-white focus-visible:outline-2 focus-visible:outline-white",
          "w-10 justify-center sm:justify-start xl:w-56",
        )}
      >
        <Search className="size-4 shrink-0" />
        <span className="hidden flex-1 text-left sm:inline">Search…</span>
        <span className="hidden xl:inline">
          <Kbd>Ctrl K</Kbd>
        </span>
      </button>
      <Clock />
      <BusinessSwitcher />
      <NotificationBell />
      <UserMenu />
    </header>
  );
}
