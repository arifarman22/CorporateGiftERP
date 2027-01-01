"use client";

import { useEffect, useState } from "react";
import { SelectField, TextField } from "@/components/ui/form-field";
import { apiRequest } from "@/lib/api/client";
import { CURRENCY_OPTIONS } from "@/lib/currencies";
import { POSITIVE } from "@/lib/form-check";
import { formatDate } from "@/lib/format";
import { todayIso } from "@/lib/validation";

interface Rate {
  rate: number;
  date: string;
}

/**
 * Fills in the rate of a currency on a day when either changes (not for BDT, or when it is `off`).
 * Returns what to show at the box of the rate.
 */
export function useDayRate(currency: string, date: string, onRate: (rate: string) => void, off = false): { hint?: string; error?: string } {
  const day = date || todayIso();
  const key = `${currency} ${day}`;
  const [found, setFound] = useState<{ key: string; value: Rate | null; error?: string } | null>(null);
  const wanted = currency !== "BDT" && !off;

  useEffect(() => {
    if (!wanted) return;
    let cancelled = false;
    apiRequest<Rate>(`/api/common/exchange-rate?currency=${currency}&date=${day}`).then(
      (value) => {
        if (cancelled) return;
        setFound({ key: `${currency} ${day}`, value });
        onRate(String(value.rate));
      },
      (error: Error) => {
        if (cancelled) return;
        setFound({ key: `${currency} ${day}`, value: null, error: error.message });
        // The rate of another currency or day must not stay behind.
        onRate("");
      },
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new currency or day asks for a rate; onRate is new on every render
  }, [currency, day, wanted]);

  if (!wanted) return {};
  const current = found?.key === key ? found : null;
  if (!current) return { hint: "Loading the rate…" };
  return current.value ? { hint: `Market rate of ${formatDate(current.value.date)}: ${current.value.rate}. You can change it` } : { error: current.error };
}

/**
 * Currency and its rate to BDT. The rate of the day is filled in by itself when the currency or the
 * day changes; it can be typed over, for example with the rate of the bank.
 */
export function CurrencyFields({ currency, rate, date, onChange }: { currency: string; rate: string; date: string; onChange: (change: { currency?: string; exchangeRate?: string }) => void }) {
  const foreign = currency !== "BDT";
  const { hint, error } = useDayRate(currency, date, (exchangeRate) => onChange({ exchangeRate }));
  return (
    <div className="grid grid-cols-2 gap-3">
      <SelectField label="Currency" required value={currency} options={CURRENCY_OPTIONS} onChange={(e) => onChange({ currency: e.target.value, exchangeRate: e.target.value === "BDT" ? "1" : "" })} />
      <TextField label="Rate to BDT" required {...POSITIVE} inputMode="decimal" value={rate} disabled={!foreign} onChange={(e) => onChange({ exchangeRate: e.target.value })} hint={hint} error={rate ? undefined : error} />
    </div>
  );
}
