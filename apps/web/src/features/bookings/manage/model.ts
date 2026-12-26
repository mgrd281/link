import { wallClock } from "@/lib/time/zoned-core";

/**
 * The manage page's plain parts (ADR 0110 §9): who is asking (the token, or the reference and the code), which button
 * was pressed, what state the booking is in for the page, and the moves left. Pure, so the unit tests read them.
 */

/** What authorises the next step: the token from the fragment, or the reference and code from the e-mail. */
export type ManageAuth = { token: string } | { reference: string; code: string };

/**
 * The form "Vertrag widerrufen" for a creator's visitors (§ 356a BGB): one address for every place that leads to it, in the
 * reader's language, the creator's username in it. Without a name the form asks with whom the appointment is.
 */
export const revokeHref = (lang: string, username = ""): string => `/${lang}/termin?widerruf=${encodeURIComponent(username)}`;

/** A message above a screen (`booking.manage.<notice>`, `gone` from `booking.flow`). */
export type ManageNotice = "notFound" | "locked" | "failed" | "pickTime" | "gone" | "noMoves";

/** The button pressed: each screen's form names its step in `op` (`day:<YYYY-MM-DD>` changes the move's day). */
export type ManageOp =
  | { op: "open" }
  | { op: "view" }
  | { op: "cancel" }
  | { op: "cancelYes" }
  | { op: "move"; day: string | null }
  | { op: "moveTo" }
  | { op: "forget" }
  | { op: "forgetYes" }
  | { op: "revoke" }
  | { op: "revokeYes" };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const SIMPLE = ["open", "view", "cancel", "cancelYes", "move", "moveTo", "forget", "forgetYes", "revoke", "revokeYes"] as const;

/** The pressed button; anything else opens (a reload of the code form's answer, a hand-made POST). */
export function readOp(value: string): ManageOp {
  if (value.startsWith("day:")) {
    const day = value.slice(4);
    return { op: "move", day: DAY.test(day) ? day : null };
  }
  const simple = SIMPLE.find((item) => item === value) ?? "open";
  return simple === "move" ? { op: "move", day: null } : { op: simple };
}

/** The token if one was sent, else the reference and code (both kept as typed, at most 20 characters). */
export function readAuth(token: string, reference: string, code: string): ManageAuth {
  return token !== "" ? { token: token.slice(0, 80) } : { reference: reference.trim().slice(0, 20), code: code.trim().slice(0, 20) };
}

/**
 * The token in an address's fragment (`#<id>.<mac>`, server/tokens.ts), or "" for any other fragment: a field's address in
 * the error summary, the page's own `#main`. A link that broke on its way still counts as one: its visitor reads that it
 * opens nothing.
 */
export function tokenIn(hash: string): string {
  try {
    const fragment = decodeURIComponent(hash.slice(1));
    return fragment.includes(".") ? fragment : "";
  } catch {
    return "";
  }
}

/** The parts of a booking `manageState` reads. */
export interface StateRow {
  status: string;
  ends_at: string;
  cancel_until: string;
}

/**
 * - `changeable`: requested or confirmed and before the cut-off: Verschieben, Absagen;
 * - `closed`: after the cut-off and before the end: the creator's contact, no buttons;
 * - `past`: ended (read-only for 30 days);
 * - `ended`: cancelled, declined, expired or an unconfirmed hold.
 */
export type ManageState = "changeable" | "closed" | "past" | "ended";

export function manageState(row: StateRow, now: Date): ManageState {
  const live = row.status === "requested" || row.status === "confirmed";
  if (live && now.getTime() <= Date.parse(row.cancel_until)) return "changeable";
  if (Date.parse(row.ends_at) <= now.getTime()) return "past";
  return live ? "closed" : "ended";
}

/** The visitor's moves left, or null when there is no limit. */
export function movesLeft(row: { reschedules: number; reschedule_max: number | null }): number | null {
  return row.reschedule_max === null ? null : Math.max(0, row.reschedule_max - row.reschedules);
}

/** Step 2's parts of the day, by the local clock: before 12, before 17, from 17. */
export function periodOf(zone: string, at: Date): "morning" | "afternoon" | "evening" {
  const clock = wallClock(zone, at);
  const minute = clock.hour * 60 + clock.minute;
  return minute < 720 ? "morning" : minute < 1020 ? "afternoon" : "evening";
}

/** The parts of a booking `revocable` reads. */
export interface RevocableRow {
  status: string;
  agreement?: { withdrawal: string; contract_at: string | null; withdraw_until: string | null; withdrawn_at: string | null } | null | undefined;
}

/**
 * Whether "Vertrag widerrufen" stands on "Dein Termin": the booking had a price and the right to withdraw, its time still
 * runs (or no contract is made yet: a request), and it was not used. It does not hang on the creator's cut-off, on the
 * start, or on a cancellation: whoever gave up the appointment may still end the contract.
 */
export function revocable(row: RevocableRow, now: Date): boolean {
  const agreed = row.agreement;
  if (agreed?.withdrawal !== "standard" || agreed.withdrawn_at !== null) return false;
  // A request that ended before a contract was made leaves nothing to withdraw from.
  if (agreed.contract_at === null) return row.status === "requested" || row.status === "pending_code";
  return agreed.withdraw_until === null || now.getTime() < Date.parse(agreed.withdraw_until);
}

/** The form's fields (§ 356a (2) BGB), in its order; "with whom" only where the page cannot know it. */
export const REVOKE_FIELDS = ["name", "contract", "creator", "email"] as const;
export type RevokeField = (typeof REVOKE_FIELDS)[number];
/** The longest each may be (booking_withdraw). */
export const REVOKE_MAX = { name: 120, contract: 500, creator: 200, email: 254 } as const satisfies Record<RevokeField, number>;

const OPEN = new Set(["pending_code", "requested", "confirmed"]);

/** "Meine Angaben löschen" (booking_visitor_forget): for a closed or past booking, once, while details are kept. */
export const forgettable = (row: StateRow & { visitor: { email: string | null } }, now: Date): boolean =>
  row.visitor.email !== null && !(OPEN.has(row.status) && Date.parse(row.ends_at) > now.getTime());

/*
 * The screens as data (the island's state): every word already in the address's language, every time already
 * formatted in the creator's zone, so the browser only draws them (view.tsx). A screen travels back to the server as
 * the action's previous state (React binds it into the form without JavaScript), so it holds nothing but plain values.
 */

/** A button of a screen's form: what it does (`op`) and its words. */
export interface ManageAct {
  op: string;
  label: string;
  variant: "primary" | "secondary" | "ghost";
  icon?: "calendar" | "ics" | undefined;
}

export interface ManageMessage {
  /** `data-manage-notice` or `data-manage-done`. */
  key: string;
  done: boolean;
  tone: "info" | "warning" | "success";
  text: string;
}

export interface ManageCreator {
  title: string;
  /** Up to two initials, for a creator without a picture. */
  initials: string;
  /** The optimizer's address of the creator's picture (src, srcSet, sizes), or null for the initials. */
  avatar: { src: string; srcSet: string | null; sizes: string | null } | null;
  /** The creator's accent: the picture's ring. */
  accent: string;
}

interface Opened {
  auth: ManageAuth;
  creator: ManageCreator;
  messages: ManageMessage[];
}

export interface ManageFact {
  label: string;
  value: string;
  /** `data-manage-status` on the status's value. */
  status?: string | undefined;
  ltr?: boolean | undefined;
}

/** A field of the withdrawal form with what was typed and its problem. */
export interface RevokeInput {
  name: RevokeField;
  label: string;
  hint?: string | undefined;
  value: string;
  error: string | null;
}

export type ManageScreen =
  | {
      kind: "code";
      title: string;
      intro: string;
      reference: { label: string; hint: string; value: string };
      code: { label: string; hint: string };
      open: ManageAct;
      lost: string;
      messages: ManageMessage[];
    }
  | (Opened & {
      kind: "booking";
      facts: ManageFact[];
      /** Lines under the facts ("Ändern oder absagen bis …", the moves left, "Dieser Termin ist vorbei."). */
      lines: string[];
      acts: ManageAct[];
      /** "In den Kalender": a native POST of the token to the .ics route. */
      ics: string | null;
      closed: { text: string; title: string; email: string | null; phone: string | null } | null;
      bookNew: { href: string; label: string } | null;
      forget: ManageAct | null;
    })
  | (Opened & {
      kind: "cancel";
      title: string;
      when: string;
      reason: { label: string; hint: string };
      /** While the contract may also be withdrawn from: what that would mean, and the way to the form. */
      revoke: { text: string; act: ManageAct } | null;
      key: string;
      acts: ManageAct[];
    })
  | (Opened & { kind: "forget"; title: string; body: string; proof: string | null; acts: ManageAct[] })
  /** "Vertrag widerrufen": the form (§ 356a (2) BGB), filled in when it was opened from a booking (`auth`). */
  | {
      kind: "revoke";
      auth: ManageAuth | null;
      /** The page address the form was opened for, "" without one. */
      handle: string;
      title: string;
      intro: string;
      errorsTitle: string;
      fields: RevokeInput[];
      statement: string;
      submit: ManageAct;
      sending: string;
      /** What it says when it never reached the server: not received yet, and whom to write to (`unsent`). */
      failed: string;
      /** For somebody whose appointment is free, and for whoever ordered from Linkyo itself. */
      free: string;
      linkyo: { href: string; label: string } | null;
      key: string;
      messages: ManageMessage[];
    }
  /** The declaration as it was received (§ 356a (4) BGB): when, what, and what follows. */
  | {
      kind: "revoked";
      auth: ManageAuth | null;
      title: string;
      received: string;
      lines: string[];
      content: { title: string; facts: ManageFact[]; statement: string };
      contact: string;
      back: ManageAct | null;
    }
  /** After "Meine Angaben löschen": the link no longer opens anything (booking_forget raises its token version). */
  | { kind: "forgotten"; creator: ManageCreator; messages: ManageMessage[]; bookNew: { href: string; label: string } }
  | (Opened & {
      kind: "move";
      title: string;
      pinned: string;
      nearest: { legend: string; slots: { value: string; label: string }[] } | null;
      heading: string;
      previous: { op: string; label: string } | null;
      next: { op: string; label: string } | null;
      days: { op: string; weekday: string; number: string; label: string; state: "chosen" | "free" | "full" | "outside" }[];
      times: { legend: string; note: string; periods: { label: string; slots: { value: string; label: string }[] }[] } | null;
      empty: string | null;
      key: string;
      day: string;
      acts: ManageAct[];
    });

/**
 * The screen after a form that never got an answer (no connection): the same one with a word about it, so nobody takes it
 * for done, and the withdrawal form with everything typed. A receipt has no such line and stays as it is.
 */
export function unsent(screen: ManageScreen, form: FormData, words: string): ManageScreen {
  if (!("messages" in screen)) return screen;
  const typed = (name: string, before: string): string => {
    const entry = form.get(name);
    return typeof entry === "string" ? entry : before;
  };
  const messages: ManageMessage[] = [{ key: "failed", done: false, tone: "warning", text: screen.kind === "revoke" ? screen.failed : words }];
  if (screen.kind === "revoke") return { ...screen, messages, fields: screen.fields.map((field) => ({ ...field, value: typed(field.name, field.value), error: null })) };
  if (screen.kind === "code") return { ...screen, messages, reference: { ...screen.reference, value: typed("reference", screen.reference.value) } };
  return { ...screen, messages };
}
