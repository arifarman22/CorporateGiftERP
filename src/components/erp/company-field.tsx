"use client";

import { SearchSelectField, SelectField } from "@/components/ui/form-field";
import { options, type Lookups } from "./lookups";
import { WithCreate } from "./quick-create";

export interface CompanyName {
  id: string;
  code: string;
  name: string;
}

/** The chosen company; with only one company there is nothing to choose. */
export const chosenCompany = (lookups: Lookups | undefined, id: string) => id || (lookups?.companies.length === 1 ? lookups.companies[0].id : "");

/** "Ordered By": which of our companies does the business. A missing one is added on the spot. */
export function CompanyField({
  lookups,
  value,
  onChange,
  label = "Ordered By (our company)",
  hint = "The PO, challan and invoice are made in its name",
  current,
  disabled,
}: {
  lookups: Lookups | undefined;
  value: string;
  onChange: (id: string) => void;
  label?: string;
  hint?: string;
  /** Company of the saved record, which may have been deactivated since. */
  current?: CompanyName;
  disabled?: boolean;
}) {
  const companies = lookups?.companies ?? [];
  const list = current && !companies.some((c) => c.id === current.id) ? [current, ...companies] : companies;
  const field = <SearchSelectField label={label} required hint={hint} disabled={disabled} value={chosenCompany(lookups, value)} options={[{ value: "", label: "Choose our company" }, ...options(list)]} onChange={(e) => onChange(e.target.value)} />;
  if (disabled) return field;
  return (
    <WithCreate kind="company" onCreated={onChange}>
      {field}
    </WithCreate>
  );
}

/** Which of our companies an account entry is for. Not shown while there is only one. `common` allows "all of them together". */
export function CompanyChoice({ lookups, value, onChange, label = "Our company", hint, common }: { lookups: Lookups | undefined; value: string; onChange: (id: string) => void; label?: string; hint?: string; common?: string }) {
  const companies = lookups?.companies ?? [];
  if (companies.length < 2) return null;
  // The main company is first.
  return <SelectField label={label} hint={hint} value={value || (common ? "" : companies[0].id)} options={[...(common ? [{ value: "", label: common }] : []), ...companies.map((c) => ({ value: c.id, label: c.name }))]} onChange={(e) => onChange(e.target.value)} />;
}

/** Shows the rows of one of our companies; the totals below the list follow. */
export function CompanyFilter({ rows, value, onChange }: { rows: { company: CompanyName }[]; value: string; onChange: (id: string) => void }) {
  const companies = [...new Map(rows.map((r) => [r.company.id, r.company])).values()].sort((a, b) => a.name.localeCompare(b.name));
  return <SelectField label="Our company" value={value} options={[{ value: "", label: "All companies" }, ...companies.map((c) => ({ value: c.id, label: c.name }))]} onChange={(e) => onChange(e.target.value)} className="w-52" />;
}
