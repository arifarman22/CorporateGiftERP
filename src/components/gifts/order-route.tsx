"use client";

import { FileSearch, PackageCheck } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";

const ROUTES = [
  { id: "rfq", href: "/gifts/inquiries/new", icon: FileSearch, title: "With RFQ", text: "The customer asks for a price first: inquiry, quotation, then the order." },
  { id: "direct", href: "/gifts/orders/new", icon: PackageCheck, title: "Without RFQ", text: "The customer has already confirmed: enter the sales order straight away." },
] as const;

/** The two ways a sale starts, on top of both entry forms. */
export function OrderRoute({ current }: { current: "rfq" | "direct" }) {
  return (
    <nav aria-label="How this order starts" className="mb-4 grid gap-3 sm:grid-cols-2">
      {ROUTES.map(({ id, href, icon: Icon, title, text }) => {
        const on = id === current;
        return (
          <Link
            key={id}
            href={href}
            replace
            aria-current={on ? "page" : undefined}
            className={cn("flex items-center gap-3 rounded border px-4 py-3 shadow-xs focus-visible:outline-2", on ? "border-accent-strong bg-accent-soft" : "border-line-strong bg-surface hover:bg-control")}
          >
            <Icon aria-hidden="true" className={cn("size-6 shrink-0", on ? "text-accent-strong dark:text-accent" : "text-ink-faint")} />
            <span className="flex min-w-0 flex-col">
              <span className="text-sm font-semibold text-ink">{title}</span>
              <span className="text-xs text-ink-muted">{text}</span>
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
