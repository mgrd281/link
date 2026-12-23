/** Types of the parts of check-zone-parity.mjs that other code reads (zone-parity.test.ts, server/zone-parity.ts, check-bookings-live.mjs). */

export interface OffsetRow {
  /** Milliseconds since the epoch: the first instant of the offset. */
  at: number;
  /** Minutes ahead of UTC. */
  offset: number;
}

/** The zone ids of features/bookings/zone-names.ts, read from its rows. */
export declare function offeredZones(source?: string): string[];

/** The IANA primary names of features/bookings/zones.ts's ZONE_ALIASES, read from its lines. */
export declare function aliasTargets(source?: string): string[];

/** Node's offset of a zone at an instant, in minutes. */
export declare function nodeOffset(zone: string, ms: number): number;

/** Node's offsets of a zone from `fromMs` for `days` days, as public.booking_zone_offsets lists them. */
export declare function nodeTransitions(zone: string, fromMs: number, days: number): OffsetRow[];

/** The first difference of two offset lists, or null. */
export declare function firstDifference(node: readonly OffsetRow[], sql: readonly OffsetRow[]): string | null;

/** A string as an SQL literal. */
export declare function literal(value: string): string;

/** The lines a statement answers, read through `psql` in a read-only session; throws with psql's message. */
export declare function psql(url: string, sql: string): string[];
