/**
 * What step 3 and the screens after it show (ADR 0110 §8): the form again, the code screen of a held time, or the
 * success view. The island reaches them from B3's JSON answers; without JavaScript the flow's one server action
 * (server/actions.ts) returns them as the form's state, and Next.js renders the page with it in the answer of that
 * very POST (200, `no-store`): the manage token rides in the state and in hidden fields only, never in an address,
 * the history or a request log. A time that is gone, a service that changed and an offer that ended are no states
 * but addresses (step 2 with the stale time, step 1, the flow's root), which the server reads again.
 */

/** The typed fields, kept for a re-render (never in an address). */
export interface Fields {
  name: string;
  email: string;
  phone: string;
  address: string;
  note: string;
}

export const NO_FIELDS: Fields = { name: "", email: "", phone: "", address: "", note: "" };

/** A field with a problem: a typed one, or the box for the early start (never kept, never ticked by the page). */
export type FieldName = keyof Fields | "early";

/** `changed`: the offer is not the one that was shown; nothing was booked and step 3 is drawn anew. */
export type DetailsNotice = "again" | "changed" | "failed" | "holdsOpen" | "manyHolds" | "emailLimit";

/** The booking as B3 answers it (`VisitorBooking`). */
export interface ShownState {
  reference: string;
  status: string;
  startsAt: string;
  endsAt: string;
  expiresAt: string | null;
}

export type CodeNotice = "wrong" | "resent" | "extended" | "noMore" | "expired";

export type FlowOutcome =
  /**
   * Step 3 again: the fields kept, field errors or a notice, the key to send (fresh after key_reuse and busy_retry).
   * `started`: the form start to go on with, so somebody who took their time is not asked for a code after one more tick.
   */
  | { kind: "details"; fields: Fields; key: string; errors: FieldName[]; notice: DetailsNotice | null; started?: string }
  /** The code screen of a `pending_code` hold: the token and the fields ride in hidden fields of its forms only. */
  | { kind: "code"; token: string; key: string; receipt: string; fields: Fields; booking: ShownState; notice: CodeNotice | null; triesLeft: number | null; extended: boolean }
  /**
   * The success view. `email` is the address as the visitor typed it (shown in full on this first answer); `mail` the
   * first send's state once read (queued, accepted, failed); `token` empty after a reload by receipt (no correction).
   */
  | {
      kind: "success";
      token: string;
      key: string;
      receipt: string;
      email: string;
      booking: ShownState;
      mail: string | null;
      corrected: boolean;
      correctError: boolean;
    };

/** The hidden field that tells the flow's one server action which form sent it. */
export type FlowForm = "details" | "code" | "success";
