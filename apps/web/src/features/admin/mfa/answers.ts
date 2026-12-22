/**
 * What the database says about the team's second step (H2.1, ADR 0128), read in one place for the console and the
 * routes. Pure: the dashboard's bundle carries it too (features/admin/live.ts).
 */

/** What the database refuses for want of the second step (20261224100000_team_mfa.sql). */
export type MfaRefusal = "mfaRequired" | "stepUpRequired";

/** Reads `linkyo:mfaRequired` / `linkyo:stepUpRequired` out of a database error's message. */
export function mfaRefusal(error: { message?: string | undefined } | null | undefined): MfaRefusal | null {
  return (/linkyo:(mfaRequired|stepUpRequired)\b/.exec(error?.message ?? "")?.[1] as MfaRefusal | undefined) ?? null;
}

const STEPS = ["none", "registered", "foreign", "lost"] as const;

/**
 * A member's second step as `team_mfa_state` tells it: none set up, the registered one, one that nobody registered
 * ("foreign"), or a registered one that is gone at Supabase ("lost").
 */
export type MfaStep = (typeof STEPS)[number];

export interface MfaState {
  /** The team's switch: the second step is a must. */
  required: boolean;
  /** This session may use the team area. */
  ok: boolean;
  /** This session was raised by the member's registered factor. */
  here: boolean;
  step: MfaStep;
  /** The factor to ask for a code; null when there is none. */
  factor: string | null;
  /** The code from the mailbox was typed in this session within the last hour. */
  mailFresh: boolean;
}

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {});

/**
 * `admin_me().mfa` (`step` is its `state`); null while the migration is missing (no such key) or the answer is not
 * readable. Null never opens anything the database would refuse.
 */
export function readMfa(me: unknown): MfaState | null {
  const { required, ok, here, state, factor, mailFresh } = record(record(me).mfa);
  const step = STEPS.find((known) => known === state);
  if (typeof required !== "boolean" || typeof ok !== "boolean" || typeof here !== "boolean" || typeof mailFresh !== "boolean") return null;
  if (step === undefined || (factor !== null && typeof factor !== "string")) return null;
  return { required, ok, here, step, factor, mailFresh };
}

/**
 * Whether the member's session may use the team area: true on a database without the second step. An `ok: false` counts
 * whatever the rest looks like: the routes that list prepared pages have no other word to go by.
 */
export const mfaPassed = (me: unknown): boolean => record(record(me).mfa).ok !== false;
