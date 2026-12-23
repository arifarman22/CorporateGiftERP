"use client";

import { ChevronDown } from "lucide-react";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import type { Business } from "@/generated/prisma/client";
import { useSession } from "@/lib/auth/session";
import { BUSINESS_COOKIE, BUSINESSES, businessInfo } from "@/lib/business";
import { workspaces } from "@/lib/navigation/registry";

/** Remembers the business and reloads on the Dashboard, so nothing of the previous one stays on screen. */
export function switchBusiness(id: Business) {
  document.cookie = `${BUSINESS_COOKIE}=${id}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
  // A full load on purpose: it drops every list already in memory.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign("/");
}

export function BusinessIcon({ id, className }: { id: Business; className?: string }) {
  const Icon = workspaces.find((w) => w.id === businessInfo(id).workspace)?.icon;
  return Icon ? <Icon aria-hidden="true" className={className} /> : null;
}

/** Navbar menu to choose the business the whole app works in. */
export function BusinessSwitcher() {
  const { business } = useSession();
  const { label } = businessInfo(business);
  return (
    <DropdownMenu
      triggerLabel={`Business: ${label}`}
      triggerClassName="flex h-9 items-center gap-1.5 rounded-md border border-line px-2 text-[13px] font-medium text-ink hover:bg-control focus-visible:outline-2"
      trigger={
        <>
          <BusinessIcon id={business} className="size-4 shrink-0 text-accent-strong dark:text-accent" />
          <span className="hidden max-w-44 truncate md:inline">{label}</span>
          <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-ink-faint" />
        </>
      }
      menuClassName="w-60"
      items={BUSINESSES.map((b) => ({
        label: b.label,
        icon: <BusinessIcon id={b.id} />,
        checked: b.id === business,
        note: b.ready ? undefined : "Soon",
        onSelect: () => {
          if (b.id !== business) switchBusiness(b.id);
        },
      }))}
    />
  );
}
