"use client";

import { accountStore } from "@/features/account/store";
import { accessToken } from "@/lib/supabase/access-token";
import { supabaseEnabled } from "@/lib/supabase/config";

import { missingFunction } from "../billing";
import { refreshLive } from "../live";
import { mfaRefusal, type MfaRefusal } from "../mfa/answers";
import { refusalWord } from "../mfa/route-refusal";
import { withStepUp, type AskOptions, type StepUpCancelled } from "../mfa/step-up";
import { adminStore } from "../store";
import type { ActivityEvent } from "../types";
import { askTeam, bookingsChanged, fetchAccount, fetchBooking, loadDemo, refreshSummary, TIMEOUT_MS, type DatabaseError } from "./read";
import { readContact, readFound, type BookingRecord, type Contact, type Found, type Reason, type TeamMail } from "./types";

/*
 * What the team does with bookings (ADR 0110 §15): opens a contact, searches by address, sends an e-mail again, cancels
 * one booking or all future ones of a stopped account. The database decides each of them and writes the log; most want
 * a fresh code (withStepUp asks for it and runs the action once more).
 *
 * A typed address and a contact in clear are in no error, no log line and no address of a request.
 */

export type Refusal =
  | "forbidden"
  | "state"
  | "unclear"
  | "too_late"
  | "notFound"
  | "gone"
  | "notStopped"
  | "notYourself"
  | "limit"
  | "limitResend"
  | "limitEmail"
  | "busy"
  | "unavailable"
  | "failed"
  /** The answer and the look after it are both lost: nobody can say what stands, so no toast says anything. */
  | "unread";
export type Answer<T = object> = ({ ok: true } & T) | { ok: false; error: Refusal | MfaRefusal };

const no = (error: Refusal | MfaRefusal) => ({ ok: false as const, error });

/**
 * What a mass cancellation did. `creatorMailed`: whether the creator heard of it by e-mail; null when nobody can say (this
 * answer or the mail service's was lost); left out when nothing was cancelled, and in the demo, which sends no e-mail.
 */
export interface FutureCancelled {
  cancelled: number;
  creatorMailed?: boolean | null;
}

/** The key under `admin.bookings.errors`; null for "unread". A second "stepUpRequired" reads "failed", never a loop. */
export function errorWord(error: Refusal | MfaRefusal): Exclude<Refusal, "unread"> | null {
  if (error === "unread") return null;
  return error === "stepUpRequired" || error === "mfaRequired" ? "failed" : error;
}

/** The database's word and its detail (the route hands both on) as the console says it. */
function refusalOf(word: string, detail: string | undefined): Refusal {
  switch (word) {
    case "forbidden":
    case "too_late":
    case "notFound":
    case "notYourself":
    case "unavailable":
      return word;
    case "state":
      if (detail === "unknown") return "unclear";
      return detail === "gone" || detail === "notStopped" ? detail : "state";
    case "limit":
      if (detail === "resend") return "limitResend";
      return detail === "email" ? "limitEmail" : "limit";
    case "rateLimited":
      return "limit";
    case "busy_retry":
      return "busy";
    default:
      return "failed";
  }
}

// ── Asking ──────────────────────────────────────────────────────────────────────────────────────

/** A team function that sends no e-mail, asked directly. No answer is a failure: nothing was changed, so press again. */
async function ask<T>(name: string, args: Record<string, unknown>, read: (value: unknown) => T | null): Promise<Answer<{ data: T }>> {
  let answer: { data: unknown; error: DatabaseError | null };
  try {
    answer = await askTeam(name, args);
  } catch {
    return no("failed");
  }
  const { data, error } = answer;
  if (error === null) {
    const found = read(data);
    return found === null ? no("failed") : { ok: true, data: found };
  }
  if (missingFunction(error)) return no("unavailable");
  // A lock wait that ran out, or a transaction Postgres ended in a deadlock: nothing was written.
  if (error.code === "55P03" || error.code === "40P01") return no("busy");
  return no(mfaRefusal(error) ?? refusalOf(/^linkyo:(\w+)$/.exec(error.message ?? "")?.[1] ?? "", error.details));
}

/** One POST to the route that also sends the e-mails. "lost": whether the database did it is not known. */
async function post(body: Record<string, unknown>): Promise<Answer<{ body: Record<string, unknown> }> | "lost"> {
  const token = await accessToken();
  if (token === null) return no("failed");
  let response: Response;
  let answer: unknown;
  try {
    response = await fetch("/api/admin/bookings", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    answer = await response.json();
  } catch {
    return "lost";
  }
  if (typeof answer !== "object" || answer === null) return "lost";
  const said = answer as { ok?: unknown; error?: unknown; reason?: unknown };
  if (response.ok && said.ok === true) return { ok: true, body: answer as Record<string, unknown> };
  const word = typeof said.error === "string" ? said.error : "";
  const known = refusalWord(word) ?? refusalOf(word, typeof said.reason === "string" ? said.reason : undefined);
  return known === "failed" && response.status >= 500 ? "lost" : no(known);
}

/** How it stands after a lost answer; null when that cannot be read either. */
async function look<T>(read: () => Promise<T | "missing" | "unknown">): Promise<T | null> {
  try {
    const seen = await read();
    return seen === "missing" || seen === "unknown" ? null : seen;
  } catch {
    return null;
  }
}

const resent = (record: BookingRecord) => record.events.filter((event) => event.action === "resent").length;

// ── After it ────────────────────────────────────────────────────────────────────────────────────

/** The log and the figures follow each success; with real accounts the figures read together with the team (read.ts). */
function follow(): void {
  if (supabaseEnabled) void refreshLive();
  else void refreshSummary();
  bookingsChanged();
}

async function act<T>(run: () => Promise<Answer<T>>, options?: AskOptions): Promise<Answer<T> | StepUpCancelled> {
  const answer = await withStepUp<Answer<T>>(run, (seen) => (seen.ok || (seen.error !== "stepUpRequired" && seen.error !== "mfaRequired") ? null : seen.error), options);
  if (typeof answer === "object" && answer.ok) follow();
  return answer;
}

/** The demo's log, as the database writes it: who, what and a reference or a page's name, never an address. */
function logDemo(action: Extract<ActivityEvent["action"], `booking.${string}`>, target: string): void {
  const snapshot = accountStore.getSnapshot();
  if (snapshot.status === "signedIn") adminStore.record(snapshot.account.email, action, target);
}

export const bookingsTeam = {
  /** The person's details in clear, for one of the four reasons. Logged, and at most 30 an hour. */
  contact(reference: string, reason: Reason): Promise<Answer<{ contact: Contact }> | StepUpCancelled> {
    return act(async () => {
      if (!supabaseEnabled) {
        const contact = (await loadDemo()).contact(reference);
        if (contact === null) return no("gone");
        logDemo("booking.contact_viewed", reference);
        return { ok: true, contact };
      }
      const answer = await ask("admin_booking_contact", { ref: reference, reason }, readContact);
      return answer.ok ? { ok: true, contact: answer.data } : answer;
    });
  },

  /** The bookings made with an address. The log says that somebody searched, never for whom. */
  find(email: string): Promise<Answer<{ found: Found }> | StepUpCancelled> {
    return act(async () => {
      if (!supabaseEnabled) {
        const found = (await loadDemo()).find(email);
        logDemo("booking.find", "");
        return { ok: true, found };
      }
      const answer = await ask("admin_booking_find", { email }, readFound);
      return answer.ok ? { ok: true, found: answer.data } : answer;
    });
  },

  /** `before` is the record on the screen: a lost answer is judged against it. */
  resend(before: BookingRecord, mail: TeamMail): Promise<Answer | StepUpCancelled> {
    const { reference } = before;
    return act(async () => {
      if (!supabaseEnabled) {
        (await loadDemo()).resend(reference, mail.id);
        logDemo("booking.resend", reference);
        return { ok: true };
      }
      const answer = await post({ action: "resend", reference, notification: mail.id });
      if (answer !== "lost") return answer.ok ? { ok: true } : answer;
      const now = await look(() => fetchBooking(reference));
      if (now === null) return no("unclear");
      return resent(now) > resent(before) ? { ok: true } : no("failed");
    });
  },

  /** `mailed`: the person hears of it by e-mail. */
  cancel(reference: string, reason: Reason): Promise<Answer<{ mailed: boolean }> | StepUpCancelled> {
    return act(async () => {
      if (!supabaseEnabled) {
        const mailed = (await loadDemo()).cancel(reference);
        logDemo("booking.cancel", reference);
        return { ok: true, mailed };
      }
      const answer = await post({ action: "cancel", reference, reason });
      if (answer !== "lost") return answer.ok ? { ok: true, mailed: answer.body.mailed === true } : answer;
      const now = await look(() => fetchBooking(reference));
      if (now === null) return no("unread");
      // The creator's own cancellation leaves the same status: only the team's event says that this one was ours.
      if (now.status !== "cancelled_owner" || !now.events.some((event) => event.actor === "team" && event.action === "cancelled")) return no("failed");
      return { ok: true, mailed: now.mails.some((mail) => mail.kind === "cancelled" && mail.recipient === "visitor" && mail.state !== "superseded") };
    });
  },

  /**
   * All future bookings of an account the team has stopped; `counted` is the number the member saw. Its question for the
   * code is quiet: the stop before it stands, so "Nichts geändert." would be wrong, and the caller says what stays.
   */
  cancelFuture(customer: { id: string; username: string }, counted: number): Promise<Answer<FutureCancelled> | StepUpCancelled> {
    return act(
      async () => {
        if (!supabaseEnabled) {
          const cancelled = (await loadDemo()).cancelFuture(customer.id);
          if (cancelled > 0) logDemo("booking.cancel_future", customer.username);
          return { ok: true, cancelled };
        }
        const answer = await post({ action: "cancelFuture", customer: customer.id });
        if (answer !== "lost") {
          if (!answer.ok) return answer;
          const { cancelled, creatorMailed } = answer.body;
          return { ok: true, cancelled: typeof cancelled === "number" ? cancelled : counted, ...(typeof creatorMailed === "boolean" || creatorMailed === null ? { creatorMailed } : {}) };
        }
        const now = await look(() => fetchAccount(customer.id));
        if (now === null) return no("unread");
        return now.upcoming === 0 ? { ok: true, cancelled: counted, creatorMailed: null } : no("failed");
      },
      { quiet: true },
    );
  },
};
