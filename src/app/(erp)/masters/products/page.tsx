"use client";

import { ProductPhoto } from "@/components/erp/product-photo";
import { ListPage, money, NewButton, Num, qty, Status } from "@/components/erp/kit";

interface Row {
  id: string;
  sku: string;
  name: string;
  category: string | null;
  brand: string | null;
  unit: string;
  standardCost: number;
  sellingPrice: number;
  onHand: number;
  isActive: boolean;
  imageUrl: string | null;
}

export default function ProductsPage() {
  return (
    <ListPage<Row>
      title="Gift catalogue"
      subtitle="Products with specifications, branding options and supplier prices."
      endpoint="/api/masters/products"
      actions={<NewButton href="/masters/products/new" label="New product" permission="masters:create" />}
      rowHref={(r) => `/masters/products/${r.id}`}
      rowLabel={(r) => r.name}
      searchText={(r) => `${r.sku} ${r.name} ${r.category ?? ""} ${r.brand ?? ""}`}
      columns={[
        { id: "photo", header: "Photo", cell: (r) => <ProductPhoto src={r.imageUrl} name={r.name} className="size-10" /> },
        { id: "sku", header: "SKU", cell: (r) => <span className="font-mono text-xs font-semibold">{r.sku}</span>, sortValue: (r) => r.sku, hideBelow: "sm" },
        { id: "name", header: "Material Name", cell: (r) => <span className="flex flex-col"><span>{r.name}</span><span className="text-xs text-ink-faint">{[r.category, r.brand].filter(Boolean).join(" · ")}</span></span>, sortValue: (r) => r.name },
        { id: "cost", header: "Std. cost", cell: (r) => <Num>{money(r.standardCost)}</Num>, sortValue: (r) => r.standardCost, className: "text-right", hideBelow: "lg" },
        { id: "price", header: "List price", cell: (r) => <Num>{money(r.sellingPrice)}</Num>, sortValue: (r) => r.sellingPrice, className: "text-right", hideBelow: "md" },
        { id: "stock", header: "On hand", cell: (r) => <Num tone={r.onHand ? undefined : "muted"}>{qty(r.onHand)} <span className="text-xs text-ink-faint">{r.unit}</span></Num>, sortValue: (r) => r.onHand, className: "text-right" },
        { id: "status", header: "Status", cell: (r) => <Status status={r.isActive ? "APPROVED" : "CLOSED"} label={r.isActive ? "Active" : "Inactive"} /> },
      ]}
    />
  );
}
