"use client";

import { FileDown } from "lucide-react";
import { useState } from "react";
import { ListPage, money, Num, qty } from "@/components/erp/kit";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/form-field";
import { apiRequest } from "@/lib/api/client";
import { exportCsv, MONEY_FMT, QTY_FMT, exportExcel, type ExportColumn } from "@/lib/export";
import { todayIso } from "@/lib/validation";

interface Row {
  id: string;
  product: { id: string; sku: string; name: string; unit: string; category: string | null };
  warehouse: { id: string; name: string };
  qty: number;
  reserved: number;
  available: number;
  value: number;
  avgCost: number;
}

const COLUMNS: ExportColumn<Row>[] = [
  { header: "SKU", value: (r) => r.product.sku },
  { header: "Product", value: (r) => r.product.name },
  { header: "Category", value: (r) => r.product.category ?? "" },
  { header: "Warehouse", value: (r) => r.warehouse.name },
  { header: "On hand", value: (r) => r.qty, numFmt: QTY_FMT },
  { header: "Reserved", value: (r) => r.reserved, numFmt: QTY_FMT },
  { header: "Available", value: (r) => r.available, numFmt: QTY_FMT },
  { header: "Average cost", value: (r) => r.avgCost, numFmt: MONEY_FMT },
  { header: "Value", value: (r) => r.value, numFmt: MONEY_FMT },
];

const categoryOf = (r: Row) => r.product.category ?? "No category";

export default function StockPage() {
  const [category, setCategory] = useState("");
  const exportAll = async (kind: "xlsx" | "csv") => {
    const rows = await apiRequest<Row[]>("/api/inventory/stock");
    if (kind === "csv") exportCsv(`stock-${todayIso()}`, COLUMNS, rows);
    else await exportExcel(`stock-${todayIso()}`, "Stock balance", COLUMNS, rows, `As of ${todayIso()}`);
  };
  return (
    <ListPage<Row>
      title="Stock balance"
      subtitle="On hand, reserved for orders and available, per warehouse. Goods received on a purchase order and cartons or packaging bought on an order are added by themselves."
      endpoint="/api/inventory/stock"
      actions={
        <>
          <Button onClick={() => void exportAll("xlsx")}>
            <FileDown aria-hidden="true" className="size-3.5" />
            Excel
          </Button>
          <Button onClick={() => void exportAll("csv")}>CSV</Button>
        </>
      }
      rowFilter={(r) => !category || categoryOf(r) === category}
      above={(rows) => <SelectField label="Category" value={category} options={[{ value: "", label: `All (${rows.length})` }, ...[...new Set(rows.map(categoryOf))].sort().map((c) => ({ value: c, label: `${c} (${rows.filter((r) => categoryOf(r) === c).length})` }))]} onChange={(e) => setCategory(e.target.value)} className="w-52" />}
      rowHref={(r) => `/inventory/moves?productId=${r.product.id}`}
      rowLabel={(r) => `${r.product.name} in ${r.warehouse.name}`}
      searchText={(r) => `${r.product.sku} ${r.product.name} ${r.product.category ?? ""} ${r.warehouse.name}`}
      columns={[
        { id: "product", header: "Product", cell: (r) => <span className="flex flex-col"><span>{r.product.name}</span><span className="font-mono text-xs text-ink-faint">{r.product.sku}</span></span>, sortValue: (r) => r.product.name },
        { id: "category", header: "Category", cell: (r) => r.product.category ?? "—", sortValue: (r) => r.product.category ?? "", hideBelow: "lg" },
        { id: "warehouse", header: "Warehouse", cell: (r) => r.warehouse.name, sortValue: (r) => r.warehouse.name, hideBelow: "sm" },
        { id: "qty", header: "On hand", cell: (r) => <Num>{qty(r.qty)} <span className="text-xs text-ink-faint">{r.product.unit}</span></Num>, sortValue: (r) => r.qty, className: "text-right" },
        { id: "reserved", header: "Reserved", cell: (r) => <Num tone={r.reserved ? undefined : "muted"}>{qty(r.reserved)}</Num>, sortValue: (r) => r.reserved, className: "text-right" },
        { id: "available", header: "Available", cell: (r) => <Num className="font-semibold">{qty(r.available)}</Num>, sortValue: (r) => r.available, className: "text-right" },
        { id: "avg", header: "Avg. cost", cell: (r) => <Num>{money(r.avgCost)}</Num>, sortValue: (r) => r.avgCost, className: "text-right", hideBelow: "lg" },
        { id: "value", header: "Value", cell: (r) => <Num>{money(r.value)}</Num>, sortValue: (r) => r.value, className: "text-right", hideBelow: "md" },
      ]}
      footer={(rows) => ({ value: <Num>{money(rows.reduce((t, r) => t + r.value, 0))}</Num> })}
    />
  );
}
