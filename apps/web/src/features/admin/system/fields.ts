import type { Heartbeat } from "./state";

/*
 * Reading an answer of the database field by field: a value of a wrong shape is null, never half of it. Shared by the
 * System card (state.ts) and Buchungen (bookings/types.ts). Pure and small, so a screen that reads bookings carries no
 * rule of the card.
 */

type Fields = Record<string, unknown>;
export const fields = (value: unknown): Fields | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Fields) : null);
export const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;
export const isFlag = (value: unknown): value is boolean => typeof value === "boolean";
export const isText = (value: unknown): value is string => typeof value === "string";
export const isTextOrNull = (value: unknown): value is string | null => value === null || typeof value === "string";
export const isTime = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));
export const isTimeOrNull = (value: unknown): value is string | null => value === null || isTime(value);
export const isOneOf = <T extends string>(known: readonly T[], value: unknown): value is T => known.some((entry) => entry === value);

/** Every entry of a list, or null when one of them does not read: half a list would hide what is missing. */
export function readAll<T>(value: unknown, read: (entry: unknown) => T | null): T[] | null {
  if (!Array.isArray(value)) return null;
  const all = value.map(read);
  return all.every((entry): entry is T & {} => entry !== null) ? all : null;
}

/** The named fields of `value` when `is` holds for each of them, else null; what else it carries is dropped. */
export function readFields<K extends string, V>(value: unknown, keys: readonly K[], is: (field: unknown) => field is V): Record<K, V> | null {
  const from = fields(value);
  if (from === null) return null;
  const read = {} as Record<K, V>;
  for (const key of keys) {
    const field = from[key];
    if (!is(field)) return null;
    read[key] = field;
  }
  return read;
}

export function readHeartbeat(value: unknown): Heartbeat | null {
  const { job, lastRunAt, lastOkAt } = fields(value) ?? {};
  return typeof job === "string" && isTimeOrNull(lastRunAt) && isTimeOrNull(lastOkAt) ? { job, lastRunAt, lastOkAt } : null;
}

/** `connected`, `stale`, `broken` and `brokenLately`, as `admin_system_state()` and `admin_bookings_summary()` count them. */
export const readCalendars = (value: unknown) => readFields(value, ["connected", "stale", "broken", "brokenLately"], isCount);
