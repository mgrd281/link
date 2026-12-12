/**
 * The creator's fan list as the dashboard shows it (ADR 0122): GET /api/fans's answer, the demo's samples, the CSV.
 * Pure: the Fans screen and the route share it.
 */

export interface Fan {
  id: string;
  email: string;
  /** When the fan confirmed (ISO 8601). */
  confirmedAt: string;
  /** The sign-up block the address came from (its id on the page). */
  source: string;
}

export interface FanCounts {
  confirmed: number;
  /** Waiting for their link (still valid). */
  pending: number;
  /** Left in the last FAN_UNSUBSCRIBED_DAYS days. */
  unsubscribed: number;
}

export interface FanList {
  /** Creator pages take sign-ups now (the server switch, `fanListEnabled`). */
  available: boolean;
  cap: number;
  counts: FanCounts;
  /** Confirmed fans, newest first. */
  fans: Fan[];
}

const count = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);

/** `my_fan_counts()`'s answer. */
export function parseCounts(value: unknown): FanCounts {
  const record = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  return { confirmed: count(record.confirmed), pending: count(record.pending), unsubscribed: count(record.unsubscribed) };
}

/** Characters that make a spreadsheet read a cell as a formula (CSV injection), as the team console's export. */
const FORMULA_START = /^[=+\-@\t\r]/;

/** One CSV cell: quoted, inner quotes doubled, a formula-looking text kept as text (a leading apostrophe). */
export const csvCell = (value: string): string => `"${(FORMULA_START.test(value) ? `'${value}` : value).replace(/"/g, '""')}"`;

export interface CsvHeader {
  email: string;
  confirmed: string;
  source: string;
}

/**
 * The list as CSV, one row per confirmed fan, newest first: the address, when they confirmed (ISO 8601, UTC) and the
 * sign-up block's title on the page (its id when the block is gone). Nothing else: no IP address, no browser.
 */
export function fansCsv(fans: readonly Fan[], header: CsvHeader, sourceName: (id: string) => string): string {
  const rows = fans.map((fan) => [fan.email, fan.confirmedAt, sourceName(fan.source)]);
  return [[header.email, header.confirmed, header.source], ...rows].map((row) => row.map(csvCell).join(",")).join("\n");
}
