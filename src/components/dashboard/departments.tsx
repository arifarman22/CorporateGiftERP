"use client";

import Link from "next/link";
import { useSession } from "@/lib/auth/session";
import { businessInfo } from "@/lib/business";
import { cn } from "@/lib/cn";

/** Large buttons to the departments the signed-in person may open; the chosen business stands out. */
export function Departments() {
  const { workspaces, business } = useSession();
  const own = businessInfo(business).workspace;
  return (
    <nav aria-label="Departments" className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
      {workspaces
        .filter((w) => w.status === "active")
        .map(({ id, href, label, icon: Icon }) => (
          <Link
            key={id}
            href={href}
            className={cn(
              "flex min-h-14 items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-[15px] font-semibold shadow-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2",
              id === own ? "brand-bar border-transparent text-white" : "border-line bg-surface text-ink hover:border-accent-strong hover:bg-accent-soft",
            )}
          >
            <Icon aria-hidden="true" className={cn("size-5 shrink-0", id !== own && "text-accent-strong dark:text-accent")} />
            <span className="min-w-0">{label}</span>
          </Link>
        ))}
    </nav>
  );
}
