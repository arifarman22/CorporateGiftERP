"use client";

import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/auth/session";
import { businessInfo, DEFAULT_BUSINESS } from "@/lib/business";
import { BusinessIcon, switchBusiness } from "./business-switcher";
import { PageContainer } from "./page";

/** Shown while a business that has no module yet is selected in the navbar. */
export function BusinessNotReady({ page }: { page?: string }) {
  const { business } = useSession();
  const { label, module } = businessInfo(business);
  const fallback = businessInfo(DEFAULT_BUSINESS).label;
  return (
    <PageContainer>
      <div className="mx-auto mt-16 flex max-w-md flex-col items-center gap-3 rounded border border-line bg-surface p-8 text-center shadow-xs">
        <BusinessIcon id={business} className="size-8 text-ink-faint" />
        <h1 className="text-base font-semibold text-ink">{page ? `${page} is not available for ${label}` : `${label} is not built yet`}</h1>
        <p className="text-[13px] text-ink-muted">
          {label} is {module} of the ERP and has no records yet. Customers, suppliers and the catalogue are shared, so you can already open them from the menu.
        </p>
        <Button variant="secondary" onClick={() => switchBusiness(DEFAULT_BUSINESS)}>
          Switch to {fallback}
        </Button>
      </div>
    </PageContainer>
  );
}
