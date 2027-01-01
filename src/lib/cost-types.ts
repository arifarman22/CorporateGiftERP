/**
 * Kinds of cost on an order. `direct` costs are part of the cost of the goods (actual COGS); the
 * others lower the order contribution. Users may also type a name of their own.
 * `stocked` ones are things, not services: they are bought into stock and used from it.
 */
export const COST_TYPES = [
  { id: "PRINTING", label: "Printing", direct: true },
  { id: "BRANDING", label: "Branding", direct: true },
  { id: "PACKAGING", label: "Packaging", direct: true, stocked: true },
  { id: "CARTON", label: "Carton", direct: true, stocked: true },
  { id: "TRANSPORT", label: "Transport", direct: true },
  { id: "FREIGHT", label: "Freight", direct: true },
  { id: "LABOUR", label: "Labour / loading", direct: true },
  { id: "DESIGN", label: "Design / artwork", direct: true },
  { id: "CUSTOMS", label: "Customs", direct: true },
  { id: "VAT", label: "VAT (not recoverable)", direct: true },
  { id: "COMMISSION", label: "Commission", direct: false },
  { id: "OTHER", label: "Other", direct: false },
] as const;

const builtIn = (type: string) => COST_TYPES.find((t) => t.id === type || t.label.toLowerCase() === type.toLowerCase());

/** Name shown for a stored type: the built-in label, or the text the user typed. */
export const costTypeLabel = (type: string) => COST_TYPES.find((t) => t.id === type)?.label ?? type;

/** What is stored: a typed name that is a built-in type becomes that type, whose kind is fixed. */
export function costType(type: string, isDirect: boolean | undefined) {
  const known = builtIn(type.trim());
  return known ? { type: known.id as string, isDirect: known.direct } : { type: type.trim(), isDirect: isDirect ?? true };
}

/** Cartons and packaging: the cost needs the item, the warehouse and the quantity used. */
export const isStocked = (type: string) => {
  const known = builtIn(type.trim());
  return !!known && "stocked" in known;
};

/** Product category of cartons and packaging. */
export const PACKAGING_CATEGORY = "Packaging";

/** Heads for rent, salary and other costs of the company as a whole. */
export const OFFICE_CATEGORIES = ["Office rent", "Salary", "Electricity", "Internet and phone", "Stationery", "Travel and conveyance", "Repair and maintenance", "Bank charge", "Marketing", "Other"] as const;
