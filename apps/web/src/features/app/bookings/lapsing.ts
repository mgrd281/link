import type { BookingRow } from "./types";

/** Home says that a request is about to lapse from two hours before. */
const NOTICE = 2 * 60 * 60_000;

export interface LapsingRequest {
  id: string;
  name: string | null;
  expiresAt: string;
}

/** What Home gets (home/booking-home.tsx): the request and its time, already written out in the creator's zone. */
export type HomeRequest = LapsingRequest & { time: string };

/** The open requests that have not lapsed yet, each with its lapse. */
const open = (rows: readonly BookingRow[], now: number) =>
  rows.flatMap((row) => {
    const at = row.status === "requested" && row.expiresAt !== null ? Date.parse(row.expiresAt) : 0;
    return at > now ? [{ row, at }] : [];
  });

/** The open request that lapses first, if that is within two hours; null otherwise. */
export function lapsingRequest(rows: readonly BookingRow[], now: number): LapsingRequest | null {
  const [first] = open(rows, now).sort((a, b) => a.at - b.at);
  if (!first || first.at - now > NOTICE) return null;
  const name = first.row.visitorName?.trim() ?? "";
  return { id: first.row.id, name: name === "" ? null : name, expiresAt: new Date(first.at).toISOString() };
}

/** When `lapsingRequest` can answer something else for the same rows: a request comes within two hours, or lapses. */
export function lapsingMoment(rows: readonly BookingRow[], now: number): number | null {
  const moments = open(rows, now).map(({ at }) => (at - NOTICE > now ? at - NOTICE : at));
  return moments.length > 0 ? Math.min(...moments) : null;
}
