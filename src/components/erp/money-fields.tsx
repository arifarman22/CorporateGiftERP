"use client";

import { SelectField } from "@/components/ui/form-field";
import { round2 } from "@/lib/money";
import { plainNumber } from "@/lib/form-check";
import { money } from "./kit";
import { accountLabel, type Lookups, PAYMENT_METHODS, usualAccount } from "./lookups";
import { WithCreate } from "./quick-create";

type Paid = { method: string; accountId: string };
/** What a saved payment already did to its account; it is taken back when the payment is corrected. */
type Earlier = { accountId: string; amount: number };

/** What is in the chosen account now and after this amount; a warning when it is not enough. */
function balanceNote(lookups: Lookups | undefined, accountId: string, sign: 1 | -1, amount: string, earlier?: Earlier): { hint?: string; error?: string } {
  const account = lookups?.moneyAccounts.find((a) => a.id === accountId);
  if (!account || account.balance === null) return {};
  const now = round2(account.balance - (earlier?.accountId === accountId ? sign * earlier.amount : 0));
  const value = Number(plainNumber(amount)) || 0;
  if (!value) return { hint: `In this account now: ${money(now)}` };
  const after = round2(now + sign * value);
  if (sign < 0 && after < 0 && !account.allowOverdraft) return { error: `Only ${money(now)} is in this account. ${money(-after)} is missing` };
  return { hint: `Now ${money(now)}, after this ${money(after)}` };
}

/** How money was paid or received and the account it goes through. The account follows the method until one is chosen. */
export function MoneyFields({ direction, value, amount, earlier, lookups, onChange }: { direction: "in" | "out"; value: Paid; amount: string; earlier?: Earlier; lookups: Lookups | undefined; onChange: (value: Paid) => void }) {
  const accountId = value.accountId || usualAccount(lookups, value.method);
  return (
    <>
      <SelectField label={direction === "in" ? "Received by" : "Paid by"} required value={value.method} options={PAYMENT_METHODS} onChange={(e) => onChange({ method: e.target.value, accountId: "" })} />
      <WithCreate kind="account" onCreated={(id) => onChange({ ...value, accountId: id })}>
        <SelectField
          label={direction === "in" ? "Into account (+)" : "From account (−)"}
          required
          value={accountId}
          options={[...(accountId ? [] : [{ value: "", label: "Choose an account" }]), ...(lookups?.moneyAccounts ?? []).map((a) => ({ value: a.id, label: accountLabel(a) }))]}
          onChange={(e) => onChange({ ...value, accountId: e.target.value })}
          {...balanceNote(lookups, accountId, direction === "in" ? 1 : -1, amount, earlier)}
        />
      </WithCreate>
    </>
  );
}

/** A cost is owed to a supplier, or paid at once from one of the accounts. */
export function PaidFromField({ value, amount, lookups, onChange }: { value: { paidFrom: string; accountId: string }; amount: string; lookups: Lookups | undefined; onChange: (value: { paidFrom: string; accountId: string }) => void }) {
  const accounts = lookups?.moneyAccounts ?? [];
  return (
    <SelectField
      label="Paid from"
      required
      value={value.accountId || "PAYABLE"}
      options={[{ value: "PAYABLE", label: "Not paid yet (owed to supplier)" }, ...accounts.map((a) => ({ value: a.id, label: accountLabel(a) }))]}
      onChange={(e) => {
        const account = accounts.find((a) => a.id === e.target.value);
        onChange(account ? { paidFrom: account.code === "1110" ? "CASH" : "BANK", accountId: account.id } : { paidFrom: "PAYABLE", accountId: "" });
      }}
      {...balanceNote(lookups, value.accountId, -1, amount)}
    />
  );
}
