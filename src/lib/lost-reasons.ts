/**
 * Why inquiries are lost, and what to do about each reason. The name is what the "Mark lost"
 * form stores (with an optional detail after ": "); the words sort older, freely typed reasons.
 * The first reason that fits wins, so specific ones come before general ones.
 */
export const LOST_REASONS: readonly { name: string; words: readonly string[]; action: string }[] = [
  { name: "Payment terms", words: ["payment", "credit", "l/c", "advance"], action: "Check with Accounts whether a longer credit period or a smaller advance is affordable for this customer." },
  { name: "Minimum quantity", words: ["moq", "minimum order", "minimum qty", "minimum quantity"], action: "Ask the supplier for a lower minimum, or join this item with other orders." },
  { name: "Late quotation", words: ["deadline", "submitted late", "late submission", "too late", "late quotation"], action: "Set the quotation due date one day before the customer's own deadline, and work from the reminders." },
  { name: "Delivery time too long", words: ["delivery", "lead time", "timeline", "too long", "delay", "দেরি"], action: "Confirm stock and lead time with the supplier before quoting. Offer part delivery or faster shipping." },
  { name: "Item not available", words: ["not available", "unavailable", "out of stock", "no stock", "discontinued", "could not source"], action: "Keep a second supplier for the item and check stock before accepting the inquiry." },
  { name: "Cancelled or postponed", words: ["cancel", "postpone", "on hold", "no longer", "not needed", "budget cut", "বাতিল"], action: "Contact the customer again in 30 to 60 days and keep the quotation ready to send again." },
  { name: "No answer from the customer", words: ["no response", "no reply", "no answer", "no feedback", "not respond"], action: "Phone as well as email, ask when they will decide, and set a follow-up date." },
  { name: "Quality or specification", words: ["spec", "quality", "sample", "mismatch", "not match", "brand"], action: "Have the customer confirm the specification before quoting, and offer a sample." },
  { name: "Price too high", words: ["price", "pricing", "costly", "expensive", "cheaper", "high rate", "budget", "দাম", "দর"], action: "Ask the supplier for a better rate, offer a cheaper alternative, and ask the customer for the winning price." },
  { name: "Competitor won", words: ["competitor", "other supplier", "other vendor", "another company", "went to", "awarded"], action: "Find out who won and on what terms, and meet the person who decides." },
];

export const OTHER_REASON = "Other";
export const NO_REASON = "No reason given";

const OTHER_ACTIONS: Record<string, string> = {
  [OTHER_REASON]: "Read these reasons one by one. If the same one keeps coming back, act on it.",
  [NO_REASON]: "Ask the customer why, and write it on the inquiry.",
};

export const lostAction = (name: string) => LOST_REASONS.find((r) => r.name === name)?.action ?? OTHER_ACTIONS[name] ?? OTHER_ACTIONS[OTHER_REASON];

/** The group a stored reason belongs to. */
export function lostReasonOf(text: string | null | undefined): string {
  const value = text?.trim().toLowerCase();
  if (!value) return NO_REASON;
  const picked = [...LOST_REASONS.map((r) => r.name), OTHER_REASON].find((n) => value === n.toLowerCase() || value.startsWith(`${n.toLowerCase()}:`));
  return picked ?? LOST_REASONS.find((r) => r.words.some((w) => value.includes(w)))?.name ?? OTHER_REASON;
}
