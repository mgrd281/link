import type { Fan, FanList } from "@/features/fans/list";
import { FAN_LIST_CAP } from "@/features/fans/limits";

/**
 * The demo's fan list (ADR 0122): clearly labelled samples, on the reserved example.com domain, so no real address
 * is ever shown or stored. Dated back from `now`; the source is the page's first sign-up block when it has one.
 */
const NAMES = ["lena.beispiel", "jonas.k", "mira.sample", "yusuf.demo", "ana.test", "tom.beispiel"] as const;
const DAYS_AGO = [1, 3, 6, 11, 19, 32] as const;

export function sampleFans(now: Date, source: string): Fan[] {
  return NAMES.map((name, index) => ({
    id: `sample-${String(index + 1)}`,
    email: `${name}@example.com`,
    confirmedAt: new Date(now.getTime() - (DAYS_AGO[index] ?? 1) * 86_400_000).toISOString(),
    source,
  }));
}

export function sampleList(now: Date, source: string): FanList {
  const fans = sampleFans(now, source);
  return { available: true, cap: FAN_LIST_CAP, counts: { confirmed: fans.length, pending: 2, unsubscribed: 1 }, fans };
}
