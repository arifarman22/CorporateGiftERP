"use client";

import { ArrowLeft } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/lib/cn";

/**
 * Back on every page: the previous page in this tab, or Home when the page was
 * opened directly (new tab, bookmark, link). Hidden on Home itself.
 */
export function BackButton({ className, compactOnPhone = false }: { className?: string; compactOnPhone?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  if (pathname === "/") return null;
  return (
    <button
      type="button"
      aria-label="Go back"
      title="Back (Alt+←)"
      onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))}
      className={cn(
        "inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded border border-line bg-surface px-2 text-ink-muted transition-colors hover:bg-control hover:text-ink focus-visible:outline-2 sm:h-8 sm:min-w-8 sm:pr-2.5 print:hidden",
        // Slim text link on phones; the ::after box keeps the tap area 44px tall.
        compactOnPhone &&
          "max-sm:relative max-sm:-ml-1 max-sm:h-7 max-sm:min-w-0 max-sm:border-0 max-sm:bg-transparent max-sm:px-1 max-sm:after:absolute max-sm:after:-inset-x-1 max-sm:after:-inset-y-2.5 max-sm:after:content-['']",
        className,
      )}
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      <span className={cn("text-xs font-medium", compactOnPhone ? "max-sm:text-[13px]" : "hidden sm:inline")}>Back</span>
    </button>
  );
}
