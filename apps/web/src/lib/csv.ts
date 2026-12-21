/**
 * CSV for spreadsheets (plan B6 item 8, EG21): one formula-safe cell for every export (Statistik, the team's customer
 * list, Buchungen). A spreadsheet runs a cell that starts with = + - @, a tab or a carriage return as a formula (CSV
 * injection); such a text gets an apostrophe in front, so it stays text. Every cell is quoted and its quotes doubled.
 * Numbers are written as they are: a number is never a formula. Pure, for the browser and the server alike.
 */

/** Characters that make a spreadsheet read a cell as a formula. */
const FORMULA_START = /^[=+\-@\t\r]/;

/** One CSV cell: quoted, inner quotes doubled, and a formula-looking text kept as text; null is an empty cell. */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '""';
  const text = String(value);
  const safe = typeof value === "string" && FORMULA_START.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** Rows of cells as CSV text: cells joined by commas, rows by CRLF (RFC 4180), no line after the last. */
export function csvText(rows: readonly (readonly (string | number | null | undefined)[])[], newline: "\r\n" | "\n" = "\r\n"): string {
  return rows.map((row) => row.map(csvCell).join(",")).join(newline);
}
