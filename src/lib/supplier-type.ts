export type SupplierType = "LOCAL" | "IMPORTED";

export const SUPPLIER_TYPES: { value: SupplierType; label: string; series: string }[] = [
  { value: "LOCAL", label: "Local", series: "10001" },
  { value: "IMPORTED", label: "Imported", series: "20001" },
];

/** Whether the number is from the series of the type. Suppliers from before have six digits. */
export const supplierNoFits = (s: { code: string; type: SupplierType }) => new RegExp(`^${s.type === "IMPORTED" ? 2 : 1}\\d{4}$`).test(s.code);
