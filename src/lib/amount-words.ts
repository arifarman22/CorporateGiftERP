const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

const below100 = (n: number) => (n < 20 ? ONES[n] : [TENS[Math.floor(n / 10)], ONES[n % 10]].filter(Boolean).join(" "));

/** A whole number in the Bangladeshi count: crore, lakh, thousand, hundred. */
function words(n: number): string {
  const parts: [number, string][] = [
    [Math.floor(n / 10_000_000), "Crore"],
    [Math.floor(n / 100_000) % 100, "Lakh"],
    [Math.floor(n / 1000) % 100, "Thousand"],
    [Math.floor(n / 100) % 10, "Hundred"],
  ];
  return [...parts.filter(([count]) => count).map(([count, unit]) => `${count > 99 ? words(count) : below100(count)} ${unit}`), below100(n % 100)].filter(Boolean).join(" ");
}

/** 190800 → "One Lakh Ninety Thousand Eight Hundred Taka Only". */
export function takaInWords(amount: number): string {
  const paisa = Math.round(Math.abs(amount) * 100);
  const taka = `${words(Math.floor(paisa / 100)) || "Zero"} Taka`;
  return `${taka}${paisa % 100 ? ` and ${below100(paisa % 100)} Paisa` : ""} Only`;
}
