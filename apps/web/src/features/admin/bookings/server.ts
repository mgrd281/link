import "server-only";

import * as z from "zod";

import { mfaRefusal } from "@/features/admin/mfa/answers";
import { normaliseReference } from "@/features/bookings/reference";
import { mailsOf, ownerRefusal } from "@/features/bookings/server/owner";
import { sqlCode, type DatabaseError } from "@/features/bookings/server/respond";
import type { Db } from "@/lib/supabase/server";

import { TEAM_REASONS, type TeamBookingError } from "./contract";
import { mailCancelledCreator } from "./creator-mail";

/*
 * The team's booking actions that send mail, behind POST /api/admin/bookings (ADR 0110 §15). Each runs as the member
 * (`db` carries their token), so the permission and the second factor are the database's word; the rows it wrote come
 * back unclaimed, and the route claims and sends them as the owner route does.
 */

const guid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
/** As people type it ("ly 7k3m9q"), then as the database spells it. */
const reference = z.string().max(40).transform((typed, check) => {
  const spelled = normaliseReference(typed);
  if (spelled !== null) return spelled;
  check.addIssue({ code: "custom", message: "reference" });
  return z.NEVER;
});

export const teamBody = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("resend"), reference, notification: guid }),
  z.strictObject({ action: z.literal("cancel"), reference, reason: z.enum(TEAM_REASONS) }),
  z.strictObject({ action: z.literal("cancelFuture"), customer: guid }),
]);
export type TeamBody = z.infer<typeof teamBody>;

export interface TeamOutcome {
  status: number;
  body: Record<string, unknown>;
  headers?: Record<string, string>;
  /** The rows to claim and send after the answer. */
  mails: string[];
}

const refused = (status: number, error: TeamBookingError, reason?: string): TeamOutcome => ({
  status,
  body: { ok: false, error, ...(reason ? { reason } : {}) },
  mails: [],
});

/** A refusal of the database: the second factor's words first (they share Postgres's code with "forbidden"). */
export function teamRefusal(error: DatabaseError, now: Date = new Date()): TeamOutcome {
  const word = mfaRefusal(error);
  if (word !== null) return refused(403, word);
  if (error.code === "42501") return refused(403, "forbidden");
  const code = sqlCode(error);
  if (code === "notYourself") return refused(409, code);
  if (code === "state") return refused(409, code, error.details ?? undefined);
  const owner = ownerRefusal(error, now);
  if (owner.ok) return refused(502, "failed");
  return { status: owner.status, body: owner.body, ...(owner.headers ? { headers: owner.headers } : {}), mails: [] };
}

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {});

export async function runTeamAction(db: Db, body: TeamBody, now: Date = new Date()): Promise<TeamOutcome> {
  switch (body.action) {
    case "resend": {
      const { data, error } = await db.rpc("admin_booking_resend", { ref: body.reference, notification: body.notification });
      return error ? teamRefusal(error, now) : { status: 200, body: { ok: true }, mails: mailsOf(data) };
    }
    case "cancel": {
      const { data, error } = await db.rpc("admin_booking_cancel", { ref: body.reference, reason: body.reason });
      if (error) return teamRefusal(error, now);
      const done = record(data);
      return { status: 200, body: { ok: true, mailed: done.mailed === true }, mails: mailsOf(data) };
    }
    case "cancelFuture": {
      const { data, error } = await db.rpc("admin_bookings_cancel_future", { customer: body.customer });
      if (error) return teamRefusal(error, now);
      const done = record(data);
      const cancelled = typeof done.cancelled === "number" ? done.cancelled : 0;
      // The visitors' e-mails wait for the job (at most 5 minutes): there may be more than one request can send. The
      // creator gets one, now: whether it went out is part of the answer, and changes nothing of what is cancelled.
      const heard = cancelled > 0 ? { creatorMailed: await mailCancelledCreator(body.customer, cancelled) } : {};
      return { status: 200, body: { ok: true, cancelled, ...heard }, mails: [] };
    }
  }
}
