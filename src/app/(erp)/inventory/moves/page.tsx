"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { date, LineTable, money, Panel, qty, Td } from "@/components/erp/kit";
import { options, useLookups } from "@/components/erp/lookups";
import { ReportPage } from "@/components/erp/report";
import { SearchSelectField, SelectField } from "@/components/ui/form-field";
import { MONEY_FMT, QTY_FMT } from "@/lib/export";
import { formatDate } from "@/lib/format";

interface Move {
  id: string;
  date: string;
  qty: number;
  unitCost: number;
  sourceType: string;
  sourceNo: string;
  product: { sku: string; name: string };
  warehouse: { name: string };
}

const SOURCE: Record<string, string> = {
  GOODS_RECEIPT: "Goods receipt",
  GIFT_DELIVERY: "Delivery",
  GIFT_CREDIT_NOTE: "Customer return",
  STOCK_ADJUSTMENT: "Adjustment",
  STOCK_TRANSFER: "Transfer",
  GIFT_EXPENSE: "Packaging on an order",
  GIFT_EXPENSE_CANCEL: "Packaging cost cancelled",
};

export default function StockMovesPage() {
  const lookups = useLookups();
  const params = useSearchParams();
  const [productId, setProductId] = useState(params.get("productId") ?? "");
  const [warehouseId, setWarehouseId] = useState("");
  return (
    <ReportPage<Move[], Move>
      title="Stock movements"
      endpoint="/api/inventory/moves"
      extraQuery={`&productId=${productId}&warehouseId=${warehouseId}`}
      extraFilters={
        <>
          <SearchSelectField label="Product" value={productId} options={[{ value: "", label: "All products" }, ...options(lookups?.products)]} onChange={(e) => setProductId(e.target.value)} className="w-64" />
          <SelectField label="Warehouse" value={warehouseId} options={[{ value: "", label: "All" }, ...options(lookups?.warehouses)]} onChange={(e) => setWarehouseId(e.target.value)} className="w-48" />
        </>
      }
      exportRows={(rows) => ({
        rows,
        columns: [
          { header: "Date", value: (m) => formatDate(m.date) },
          { header: "Document", value: (m) => m.sourceNo },
          { header: "Type", value: (m) => SOURCE[m.sourceType] ?? m.sourceType },
          { header: "Product", value: (m) => m.product.name },
          { header: "Warehouse", value: (m) => m.warehouse.name },
          { header: "In", value: (m) => (m.qty > 0 ? m.qty : null), numFmt: QTY_FMT },
          { header: "Out", value: (m) => (m.qty < 0 ? -m.qty : null), numFmt: QTY_FMT },
          { header: "Unit cost", value: (m) => m.unitCost, numFmt: MONEY_FMT },
          { header: "Value", value: (m) => m.qty * m.unitCost, numFmt: MONEY_FMT },
        ],
      })}
    >
      {(rows) => (
        <Panel flush>
          <LineTable head={["Date", "Document", "Type", "Product", "Warehouse", "In", "Out", "Unit cost", "Value"]}>
            {rows.length === 0 ? (
              <tr><Td colSpan={9} className="text-ink-faint">No movements in this period.</Td></tr>
            ) : (
              rows.map((m) => (
                <tr key={m.id}>
                  <Td className="whitespace-nowrap">{date(m.date)}</Td>
                  <Td className="font-mono text-xs">{m.sourceNo}</Td>
                  <Td>{SOURCE[m.sourceType] ?? m.sourceType}</Td>
                  <Td>{m.product.name}</Td>
                  <Td>{m.warehouse.name}</Td>
                  <Td num className="text-success">{m.qty > 0 ? qty(m.qty) : ""}</Td>
                  <Td num className="text-danger">{m.qty < 0 ? qty(-m.qty) : ""}</Td>
                  <Td num>{money(m.unitCost)}</Td>
                  <Td num>{money(m.qty * m.unitCost)}</Td>
                </tr>
              ))
            )}
          </LineTable>
        </Panel>
      )}
    </ReportPage>
  );
}
