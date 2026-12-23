/** Client-side report export (blueprint §08: PDF, Excel and CSV on every report). */

export interface ExportColumn<T> {
  header: string;
  value: (row: T) => string | number | null | undefined;
  /** Excel number format for numeric columns. */
  numFmt?: string;
}

function save(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  // Neutralise spreadsheet formulas in text cells (CSV injection).
  const safe = /^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s)) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function exportCsv<T>(fileName: string, columns: ExportColumn<T>[], rows: readonly T[]) {
  const lines = [columns.map((c) => csvCell(c.header)).join(","), ...rows.map((r) => columns.map((c) => csvCell(c.value(r))).join(","))];
  save(new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }), `${fileName}.csv`);
}

export async function exportExcel<T>(fileName: string, title: string, columns: ExportColumn<T>[], rows: readonly T[], subtitle?: string) {
  const { Workbook } = await import("exceljs");
  const book = new Workbook();
  const sheet = book.addWorksheet(title.slice(0, 31));
  sheet.addRow([title]).font = { bold: true, size: 13 };
  if (subtitle) sheet.addRow([subtitle]).font = { color: { argb: "FF64748B" } };
  sheet.addRow([]);
  const head = sheet.addRow(columns.map((c) => c.header));
  head.font = { bold: true };
  head.eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
  });
  for (const row of rows) sheet.addRow(columns.map((c) => c.value(row) ?? ""));
  columns.forEach((c, i) => {
    const col = sheet.getColumn(i + 1);
    col.width = Math.min(48, Math.max(10, c.header.length + 2, ...rows.slice(0, 200).map((r) => String(c.value(r) ?? "").length + 2)));
    if (c.numFmt) col.numFmt = c.numFmt;
  });
  const buffer = await book.xlsx.writeBuffer();
  save(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${fileName}.xlsx`);
}

export const MONEY_FMT = "#,##0.00;[Red]-#,##0.00";
export const QTY_FMT = "#,##0.####";
