import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { BackButton } from "./back-button";
import type { Breadcrumb } from "@/lib/navigation/types";

/** Page content width/padding shared by workspace, list and form views. */
export function PageContainer({ children, className, full }: { children: ReactNode; className?: string; full?: boolean }) {
  return <div className={cn("mx-auto w-full px-4 pb-10 sm:px-6", !full && "max-w-7xl", className)}>{children}</div>;
}

interface PageHeadProps {
  title: ReactNode;
  indicator?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  breadcrumbs?: readonly Breadcrumb[];
  className?: string;
}

/** Page title card (Purchase module style): breadcrumb, title and actions in a white card. */
export function PageHead({ title, indicator, subtitle, actions, breadcrumbs, className }: PageHeadProps) {
  return (
    // Opaque sticky strip under the top bar: the header card (and its save buttons) stays in view,
    // and page content scrolls out of sight below it instead of showing through around it.
    // Phones: the header scrolls away with the page (wrapped actions would cover half the screen if it stuck).
    <div data-page-head className={cn("z-20 -mx-4 mb-1 bg-canvas px-4 py-2.5 sm:sticky sm:top-14 sm:-mx-6 sm:px-6 sm:py-3", className)}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5 rounded border border-line bg-surface p-3 shadow-xs">
        {/* Hidden by CSS when the title brings its own back control (globals.css: .page-head-back). */}
        <BackButton className="page-head-back" />
        <div className="flex min-w-0 flex-1 flex-col">
          {breadcrumbs && breadcrumbs.length > 0 && <PageBreadcrumbs crumbs={breadcrumbs} />}
          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
            <h1 className="line-clamp-2 text-lg font-bold tracking-tight break-words text-ink sm:truncate sm:text-xl">{title}</h1>
            {indicator}
          </div>
          {subtitle && <p className="mt-0.5 line-clamp-2 text-[13px] text-ink-muted sm:truncate">{subtitle}</p>}
        </div>
        {actions && (
          <div data-page-actions className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:border-t max-sm:border-line max-sm:pt-2.5">
            {actions}
          </div>
        )}
      </div>
    </div>
  );
}

function PageBreadcrumbs({ crumbs }: { crumbs: readonly Breadcrumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-0.5">
      <ol className="flex items-center gap-1.5 overflow-x-auto text-[12px] whitespace-nowrap text-ink-faint [scrollbar-width:none] sm:flex-wrap">
        {crumbs.map((crumb, index) => {
          const last = index === crumbs.length - 1;
          return (
            <li key={crumb.href} className="flex items-center gap-1.5">
              {index > 0 && <ChevronRight aria-hidden="true" className="size-3" />}
              {last ? (
                <span aria-current="page" className="font-medium text-ink-muted">
                  {crumb.label}
                </span>
              ) : (
                <Link href={crumb.href} className="rounded hover:text-ink-muted focus-visible:outline-2">
                  {crumb.label}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
