"use client";

import { AgingReport } from "@/components/erp/aging";

export default function PayablesPage() {
  return <AgingReport title="Payables aging" endpoint="/api/finance/reports/payables" party="Supplier" />;
}
