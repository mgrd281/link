/** What `admin_web_vitals()` answers (20261231100000_web_vitals.sql), read field by field, and what the panel makes of it. Pure. */

export const METRICS = ["lcp", "inp", "cls"] as const;
export type Metric = (typeof METRICS)[number];
export const DEVICES = ["all", "mobile", "tablet", "desktop"] as const;
export type Device = (typeof DEVICES)[number];

/** Three of four measurements stayed at or under `p75`: milliseconds, and hundredths for the jumping. */
export interface Figure {
  p75: number;
  samples: number;
}

export interface TimesRow extends Figure {
  route: string;
  device: Device;
  metric: Metric;
}

export type LoadingTimes = { status: "missing" } | { status: "ready"; rows: TimesRow[] };

export type PageTimes = { route: string; samples: number } & Partial<Record<Metric, Figure>>;

/** Google's published limits for Web Vitals: good to the first, fair to the second. */
export const RATINGS: Readonly<Record<Metric, readonly [number, number]>> = { lcp: [2500, 4000], inp: [200, 500], cls: [10, 25] };
export type Rating = "good" | "fair" | "poor";
export const rate = (metric: Metric, p75: number): Rating => (p75 <= RATINGS[metric][0] ? "good" : p75 <= RATINGS[metric][1] ? "fair" : "poor");

/** Under this many measurements a value says too little to be shown. */
export const ENOUGH = 20;

type Fields = Record<string, unknown>;
const fields = (value: unknown): Fields | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Fields) : null);
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;

function readRow(value: unknown): TimesRow | null {
  const { route, device: d, metric: m, p75, samples } = fields(value) ?? {};
  const device = DEVICES.find((known) => known === d);
  const metric = METRICS.find((known) => known === m);
  if (typeof route !== "string" || !route.startsWith("/") || device === undefined || metric === undefined) return null;
  if (!isCount(p75) || !isCount(samples) || samples === 0) return null;
  return { route, device, metric, p75, samples };
}

/** The answer; a row it cannot read is left out, and without the list there is no answer. */
export function readLoadingTimes(raw: unknown): LoadingTimes | null {
  const { rows } = fields(raw) ?? {};
  if (!Array.isArray(rows)) return null;
  return { status: "ready", rows: rows.map(readRow).filter((row) => row !== null) };
}

/** One entry per kind of page for one device class: the most measured first (by the main content's count), then by address. */
export function pagesFor(rows: readonly TimesRow[], device: Device): PageTimes[] {
  const pages = new Map<string, PageTimes>();
  for (const row of rows) {
    if (row.device !== device) continue;
    const page = pages.get(row.route) ?? { route: row.route, samples: 0 };
    page[row.metric] = { p75: row.p75, samples: row.samples };
    pages.set(row.route, page);
  }
  for (const page of pages.values()) page.samples = page.lcp?.samples ?? Math.max(page.inp?.samples ?? 0, page.cls?.samples ?? 0);
  return [...pages.values()].sort((a, b) => b.samples - a.samples || (a.route < b.route ? -1 : 1));
}
