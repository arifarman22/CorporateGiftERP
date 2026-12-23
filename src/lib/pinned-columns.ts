/**
 * Fixed columns for every list in the ERP: the selection (checkbox) column stays on the
 * left edge and the Action column on the right edge while the table scrolls sideways.
 *
 * This only marks each <table> with data-pin-start / data-pin-end; the look is in
 * globals.css ("Fixed selection and Action columns"). Put data-no-pin on a table to opt out.
 */

/** The Action column may take at most this share of the visible width, so phones keep room for data. */
const MAX_ACTION_SHARE = 0.45;

const ACTION_HEADER = /^actions?$/i;

function setFlag(table: HTMLTableElement, name: string, on: boolean) {
  if (table.hasAttribute(name) !== on) table.toggleAttribute(name, on);
}

function markTable(table: HTMLTableElement) {
  const head = table.tHead?.rows[0];
  const first = head?.cells[0];
  const last = head?.cells[head.cells.length - 1];
  // With merged body cells the first/last cell of a row is not always the first/last column.
  const merged = table.querySelector(':scope > tbody > tr > [rowspan]:not([rowspan="1"])');
  if (!head || !first || !last || first === last || merged || table.hasAttribute("data-no-pin")) {
    setFlag(table, "data-pin-start", false);
    setFlag(table, "data-pin-end", false);
    return;
  }

  // A normal record row, not an empty-state or group row that spans columns.
  const row = Array.from(table.tBodies[0]?.rows ?? []).find((r) => r.cells.length === head.cells.length);
  const firstCell = row?.cells[0];
  const lastCell = row?.cells[row.cells.length - 1];

  const checkbox = 'input[type="checkbox"], [role="checkbox"]';
  const selects = Boolean(first.querySelector(checkbox) || (firstCell?.tagName === "TD" && firstCell.querySelector(checkbox)));

  const label = last.textContent?.trim() ?? "";
  const acts = ACTION_HEADER.test(label) || (label === "" && !last.querySelector("input") && Boolean(lastCell?.querySelector("button, a")));
  const room = table.parentElement?.clientWidth ?? 0;

  setFlag(table, "data-pin-start", selects);
  setFlag(table, "data-pin-end", acts && last.offsetWidth <= room * MAX_ACTION_SHARE);
}

/** Marks the tables on the page now and whenever content changes; returns the cleanup. */
export function watchPinnedColumns(): () => void {
  let frame = 0;
  const schedule = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      document.querySelectorAll("table").forEach(markTable);
    });
  };
  // Dialogs are portaled to <body>, so the whole body is watched. Attributes are not, so marking never re-triggers.
  const observer = new MutationObserver(schedule);
  observer.observe(document.body, { childList: true, subtree: true });
  window.addEventListener("resize", schedule);
  schedule();
  return () => {
    observer.disconnect();
    window.removeEventListener("resize", schedule);
    cancelAnimationFrame(frame);
  };
}
