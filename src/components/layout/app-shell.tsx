"use client";

import { ShieldAlert, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useState, type ReactNode } from "react";
import { LogoMark } from "@/components/brand/logo-mark";
import { Button, buttonClasses } from "@/components/ui/button";
import { PageLoader } from "@/components/ui/spinner";
import { ToastProvider } from "@/components/ui/toast";
import { SessionProvider, useSession } from "@/lib/auth/session";
import { businessInfo } from "@/lib/business";
import { cn } from "@/lib/cn";
import { findWorkspace, SETUP_WORKSPACES, workspaceLinks } from "@/lib/navigation/registry";
import { watchPinnedColumns } from "@/lib/pinned-columns";
import { Awesomebar } from "./awesomebar";
import { BackButton } from "./back-button";
import { BusinessNotReady } from "./business-not-ready";
import { Navbar } from "./navbar";
import { PageContainer } from "./page";
import { Sidebar, SidebarNav } from "./sidebar";
import { SidebarRail } from "./sidebar-rail";

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <SessionProvider>
      <ToastProvider>
        <Suspense fallback={<PageLoader label="Loading Pharma Logics ERP…" />}>
          <ShellInner>{children}</ShellInner>
        </Suspense>
      </ToastProvider>
    </SessionProvider>
  );
}

const MENU_KEY = "pl_menu_collapsed";

/** Whether the menu shows icons only; remembered in this browser. */
function useCollapsedMenu() {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return typeof window !== "undefined" && localStorage.getItem(MENU_KEY) === "1";
    } catch {
      return false;
    }
  });
  const toggle = useCallback(() => setCollapsed((v) => !v), []);
  useEffect(() => {
    try {
      localStorage.setItem(MENU_KEY, collapsed ? "1" : "0");
    } catch {
      // Private windows may refuse storage; the menu still works.
    }
  }, [collapsed]);
  return [collapsed, toggle] as const;
}

function ShellInner({ children }: { children: ReactNode }) {
  const { user, loading } = useSession();
  const router = useRouter();
  const [collapsed, toggleCollapsed] = useCollapsedMenu();
  const [searchOpen, setSearchOpen] = useState(false);
  const pathname = usePathname();
  const [drawerPath, setDrawerPath] = useState<string | null>(null);
  const drawerOpen = drawerPath !== null && drawerPath === pathname;
  const setDrawerOpen = (open: boolean | ((current: boolean) => boolean)) =>
    setDrawerPath((current) => {
      const next = typeof open === "function" ? open(current !== null && current === pathname) : open;
      return next ? pathname : null;
    });

  useEffect(() => {
    if (!drawerOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerPath(null);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [drawerOpen]);

  useEffect(() => watchPinnedColumns(), []);

  useEffect(() => {
    if (!loading && user === null) router.replace("/login");
  }, [user, loading, router]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      if (key === "k" || key === "g") {
        event.preventDefault();
        setSearchOpen(true);
      } else if (key === "b") {
        event.preventDefault();
        toggleCollapsed();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleCollapsed]);

  if (loading || user === null) return <PageLoader label={loading ? "Loading Pharma Logics ERP…" : "Redirecting to sign in…"} />;

  return (
    <>
      <a href="#main" className="sr-only z-50 rounded bg-surface px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2">
        Skip to content
      </a>

      <div className="sticky top-0 z-30 print:hidden">
        <Navbar
          collapsed={collapsed}
          drawerOpen={drawerOpen}
          onToggleSidebar={toggleCollapsed}
          onToggleDrawer={() => setDrawerOpen((v) => !v)}
          onOpenSearch={() => setSearchOpen(true)}
        />
      </div>

      <div className="flex">
        {/* Above the sticky page headers (z-20), so the pages of an icon open over them. */}
        <aside className={cn("sticky top-14 z-25 hidden h-[calc(100dvh-3.5rem)] shrink-0 overflow-y-auto border-r border-line bg-surface lg:block print:hidden", collapsed ? "w-16 [scrollbar-width:none]" : "w-64")}>
          {collapsed ? (
            <SidebarRail />
          ) : (
            <Suspense fallback={<SidebarNav pathname={null} />}>
              <Sidebar />
            </Suspense>
          )}
        </aside>

        {drawerOpen && (
          <div className="fixed inset-0 z-40 lg:hidden print:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
            <button type="button" aria-label="Close menu" tabIndex={-1} className="drawer-backdrop absolute inset-0 bg-slate-900/40" onClick={() => setDrawerOpen(false)} />
            <div data-mobile-drawer className="drawer-panel absolute inset-y-0 left-0 flex w-[min(20rem,86vw)] flex-col bg-surface shadow-dropdown">
              <div className="flex h-14 shrink-0 items-center justify-between border-b border-line pr-1.5 pl-4">
                <span className="flex items-center gap-2 text-base font-semibold tracking-tight text-ink">
                  <LogoMark />
                  Pharma Logics
                </span>
                <Button variant="ghost" size="icon" aria-label="Close menu" className="size-11" onClick={() => setDrawerOpen(false)}>
                  <X />
                </Button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">
                <Suspense fallback={<SidebarNav pathname={null} />}>
                  <Sidebar onNavigate={() => setDrawerOpen(false)} />
                </Suspense>
              </div>
            </div>
          </div>
        )}

        <main id="main" className="group/main min-w-0 flex-1">
          <div className="px-3 pt-1.5 empty:hidden group-has-[[data-page-head]]/main:hidden sm:px-6 sm:pt-3 print:hidden">
            <BackButton compactOnPhone />
          </div>
          <PageGuard pathname={pathname}>{children}</PageGuard>
        </main>
      </div>

      <Awesomebar open={searchOpen} onClose={() => setSearchOpen(false)} />
    </>
  );
}

/**
 * Pages of a module (or a menu link) the user may not open show Access Denied. The API
 * refuses the same requests, so this is only the friendly face of the server rule.
 */
function PageGuard({ pathname, children }: { pathname: string; children: ReactNode }) {
  const { workspaces, business } = useSession();
  const area = findWorkspace(pathname);
  if (!area) return <>{children}</>;
  if (!SETUP_WORKSPACES.has(area.id) && !businessInfo(business).ready) return <BusinessNotReady page={area.label} />;
  const mine = workspaces.find((w) => w.id === area.id);
  const listed = workspaceLinks(area).find((l) => l.href === pathname);
  const allowed = mine && (!listed || workspaceLinks(mine).some((l) => l.href === pathname));
  if (allowed) return <>{children}</>;
  return (
    <PageContainer>
      <div role="alert" className="mx-auto mt-16 flex max-w-md flex-col items-center gap-3 rounded border border-line bg-surface p-8 text-center shadow-xs">
        <ShieldAlert aria-hidden="true" className="size-8 text-warning" />
        <h1 className="text-base font-semibold text-ink">You do not have access to this page</h1>
        <p className="text-[13px] text-ink-muted">Your role does not include {area.label}{listed ? ` › ${listed.label}` : ""}. Ask the owner or general manager if you need it.</p>
        <Link href="/" className={buttonClasses("secondary")}>
          Back to the dashboard
        </Link>
      </div>
    </PageContainer>
  );
}
