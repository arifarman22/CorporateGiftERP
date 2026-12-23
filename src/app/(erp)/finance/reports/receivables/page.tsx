"use client";

import { AgingReport } from "@/components/erp/aging";

export default function ReceivablesPage() {
  return <AgingReport title="Receivables aging" endpoint="/api/finance/reports/receivables" party="Customer" />;
}
