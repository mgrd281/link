import { vitalsRoute } from "./routes";

/** What each value is rounded to and where it stops; the script (./script.ts) and the table's check hold the same numbers. */
export const LIMITS = { lcp: { step: 100, most: 10_000 }, inp: { step: 25, most: 1_000 }, cls: { step: 1, most: 50 } } as const;

/** One page left, checked: the kind of page and what the browser could measure (ms, ms, hundredths). */
export interface VitalsReport {
  route: string;
  lcp?: number;
  inp?: number;
  cls?: number;
}

/** A report is a few dozen bytes. */
const MAX_BODY = 1024;

/** The script's body `{ t: "w", p, l?, i?, c? }`, checked; null when it is not one. */
export function parseVitals(text: string): VitalsReport | null {
  if (text.length > MAX_BODY) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const { t, p, l, i, c } = raw as Record<string, unknown>;
  const route = t === "w" && typeof p === "string" ? vitalsRoute(p) : null;
  if (route === null) return null;
  const report: VitalsReport = { route };
  for (const [metric, value] of [["lcp", l], ["inp", i], ["cls", c]] as const) {
    if (value === undefined) continue;
    const { step, most } = LIMITS[metric];
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > most || value % step !== 0) return null;
    report[metric] = value;
  }
  return Object.keys(report).length > 1 ? report : null;
}
