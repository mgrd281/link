import { localUsernameStatus, normalizeUsername } from "@/features/account/username";
import type { UsernameStatus } from "@/features/account/types";
import { findPrepared } from "@/features/previews/claim";
import { claimInDatabase } from "@/features/previews/server/claim-anywhere";
import { addressKey, MINUTE, rateLimit, retryHeaders } from "@/lib/rate-limit";
import { requestPlace } from "@/lib/request-context";
import { supabaseEnabled } from "@/lib/supabase/config";
import { anonServerSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Typing asks once per pause (username-check.ts waits 400 ms), so a person who tries a dozen names stays far under
 * this; 60 leaves room for an office behind one address. Past it the form shows no answer and goes on (ADR 0090's table).
 */
const ADDRESS_LIMIT = rateLimit({ name: "username", max: 60, windowMs: 10 * MINUTE });

/** No answer from the database within this is no answer: the form goes on without one, and no request waits for minutes. */
const DATABASE_MS = 4000;

const answer = (status: number, body: { status: UsernameStatus } | { error: string }, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

/**
 * Whether a page address is free: `GET /api/username?name=mila` → `{ "status": "ok" | "usernameTaken" | "reservedUsername"
 * | "invalidUsername" }`, for the claim forms and the sign-up (ADR 0130). An answer, never a reservation: the database
 * decides when the account is made (`/api/auth/code`, `handle_new_user`).
 *
 * Page addresses are public (a taken one answers 200 at `linkyo.app/<name>`), so this tells nothing new; the limit keeps
 * it from being a fast list. A page the team prepared for someone reads as taken, with no word that it is one; its
 * owner signs up with their e-mail address, which the server knows it by. For every name that passes the local check the
 * database is asked both things at once (is the name taken, and is it kept for a prepared page), under one limit, so the
 * time the answer takes does not say it either. Without real accounts the route does not exist (404): the
 * demo cannot know. Nothing is stored or logged. 502 when the database does not answer within `DATABASE_MS`.
 */
export async function GET(request: Request) {
  if (!supabaseEnabled) return answer(404, { error: "notFound" });
  const verdict = ADDRESS_LIMIT.take(addressKey(requestPlace(request.headers).ip));
  if (!verdict.ok) return answer(429, { error: "tooManyRequests" }, retryHeaders(verdict));
  const name = normalizeUsername(new URL(request.url).searchParams.get("name") ?? "");
  const local = localUsernameStatus(name);
  if (local !== "ok") return answer(200, { status: local });
  const signal = AbortSignal.timeout(DATABASE_MS);
  const wanted = { email: "", username: name, locale: "de" };
  const [{ data, error }, prepared] = await Promise.all([anonServerSupabase().rpc("username_status", { candidate: name }).abortSignal(signal), claimInDatabase(wanted, signal)]);
  if (error || (data !== "ok" && data !== "usernameTaken" && data !== "reservedUsername" && data !== "invalidUsername")) return answer(502, { error: "unavailable" });
  if (data === "ok" && (findPrepared(wanted).kind === "reserved" || prepared.kind === "reserved")) return answer(200, { status: "usernameTaken" });
  // Nobody knows whether the name is kept for somebody: no answer, never "free".
  if (data === "ok" && prepared.kind === "unanswered") return answer(502, { error: "unavailable" });
  return answer(200, { status: data });
}
