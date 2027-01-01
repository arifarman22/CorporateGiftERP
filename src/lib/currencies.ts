/** Currencies suppliers quote in; the first ones are used most. */
export const CURRENCIES = [
  ["BDT", "Bangladeshi taka"],
  ["USD", "US dollar"],
  ["CNY", "Chinese yuan"],
  ["INR", "Indian rupee"],
  ["EUR", "Euro"],
  ["GBP", "British pound"],
  ["AED", "UAE dirham"],
  ["AUD", "Australian dollar"],
  ["CAD", "Canadian dollar"],
  ["CHF", "Swiss franc"],
  ["HKD", "Hong Kong dollar"],
  ["IDR", "Indonesian rupiah"],
  ["JPY", "Japanese yen"],
  ["KRW", "South Korean won"],
  ["KWD", "Kuwaiti dinar"],
  ["LKR", "Sri Lankan rupee"],
  ["MYR", "Malaysian ringgit"],
  ["NPR", "Nepalese rupee"],
  ["PKR", "Pakistani rupee"],
  ["QAR", "Qatari riyal"],
  ["SAR", "Saudi riyal"],
  ["SGD", "Singapore dollar"],
  ["THB", "Thai baht"],
  ["TRY", "Turkish lira"],
  ["TWD", "Taiwan dollar"],
  ["VND", "Vietnamese dong"],
] as const;

export const CURRENCY_OPTIONS = CURRENCIES.map(([code, name]) => ({ value: code as string, label: `${code} · ${name}` }));
export const isCurrency = (code: string) => CURRENCIES.some(([c]) => c === code);
