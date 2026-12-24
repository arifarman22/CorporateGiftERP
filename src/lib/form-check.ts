/** Spread on a text box: a number of 0 or more. `title` is the message shown when it does not fit. */
export const NUMBER = { pattern: "\\d+\\.?\\d*|\\.\\d+", title: "Enter a number, 0 or more" };
/** A number above 0. */
export const POSITIVE = { pattern: "(?=.*[1-9])\\d*\\.?\\d*", title: "Enter a number above 0" };
/** Any number but 0, with an optional sign. */
export const SIGNED = { pattern: "[+\\-]?(?=.*[1-9])\\d*\\.?\\d*", title: "Enter a quantity above or below 0" };

/**
 * True when every mandatory field of the form is filled in. Otherwise the fields show what is
 * missing and the first one gets the focus. For save buttons and shortcuts outside the form.
 */
export function formComplete(id: string): boolean {
  const form = document.getElementById(id);
  return !(form instanceof HTMLFormElement) || form.reportValidity();
}
