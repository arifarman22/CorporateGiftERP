import { AppError, badRequest } from "@/lib/api/errors";
import { isCurrency } from "@/lib/currencies";
import { todayIso } from "@/lib/validation";

export interface ExchangeRate {
  currency: string;
  /** BDT for one unit. */
  rate: number;
  /** Day of the rate; the newest one may be of yesterday. */
  date: string;
}

const DAY = 86_400_000;
const back = (date: string, days: number) => new Date(Date.parse(date) - days * DAY).toISOString().slice(0, 10);

/** Only the currency and the day are sent. The sources are free and need no account. */
async function read<T>(url: string): Promise<T | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5_000), cache: "no-store" });
    return response.ok ? ((await response.json()) as T) : null;
  } catch {
    return null;
  }
}

/** Daily market rates, also of past days. */
async function fromCurrencyApi(currency: string, version: string): Promise<ExchangeRate | null> {
  const code = currency.toLowerCase();
  const data = await read<{ date?: string } & Record<string, unknown>>(`https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${version}/v1/currencies/${code}.min.json`);
  const rate = (data?.[code] as Record<string, number> | undefined)?.bdt;
  return rate && rate > 0 && data?.date ? { currency, rate, date: data.date } : null;
}

/** Only the newest rate; used when the first source does not answer. */
async function fromOpenRates(currency: string): Promise<ExchangeRate | null> {
  const data = await read<{ time_last_update_unix?: number; rates?: Record<string, number> }>(`https://open.er-api.com/v6/latest/${currency}`);
  const rate = data?.rates?.BDT;
  return rate && rate > 0 ? { currency, rate, date: new Date((data?.time_last_update_unix ?? 0) * 1000).toISOString().slice(0, 10) } : null;
}

const KEEP_MS = 3 * 3_600_000;
const kept = new Map<string, { at: number; value: ExchangeRate }>();

/** What one unit of a currency cost in BDT on a day (market rate; a bank's own rate differs a little). */
export async function exchangeRate(currency: string, date: string): Promise<ExchangeRate> {
  if (!isCurrency(currency)) throw badRequest("Choose a currency from the list.");
  const today = todayIso();
  if (date > today) throw badRequest("There is no exchange rate for a day to come.");
  if (currency === "BDT") return { currency, rate: 1, date };
  const key = `${currency}-${date}`;
  const known = kept.get(key);
  if (known && Date.now() - known.at < KEEP_MS) return known.value;
  // Today's rates are published during the day; a day can be missing, then the one before it counts.
  const found = date === today ? ((await fromCurrencyApi(currency, "latest")) ?? (await fromOpenRates(currency))) : ((await fromCurrencyApi(currency, date)) ?? (await fromCurrencyApi(currency, back(date, 1))));
  if (!found) throw new AppError(503, "RATE_UNAVAILABLE", `The ${currency} rate of ${date} could not be loaded. Type the rate.`);
  const value = { ...found, rate: Math.round(found.rate * 10_000) / 10_000 };
  if (kept.size > 500) kept.clear();
  kept.set(key, { at: Date.now(), value });
  return value;
}
