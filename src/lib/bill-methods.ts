/** How a bill reaches the customer. */
export const BILL_METHODS = [
  { value: "BY_HAND", label: "By hand" },
  { value: "COURIER", label: "Courier" },
  { value: "EMAIL", label: "Email" },
  { value: "PORTAL", label: "Customer's online portal" },
] as const;

export const billMethodLabel = (method: string | null) => BILL_METHODS.find((m) => m.value === method)?.label ?? null;
