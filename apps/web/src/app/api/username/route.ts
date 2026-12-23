import { localUsernameStatus, normalizeUsername } from "@/features/account/username";
import type { UsernameStatus } from "@/features/account/types";
import { findPrepared } from "@/features/previews/claim";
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
 * owner signs up with their e-mail address, which the server knows it by. The database is asked about its name all the
 * same, so the time the answer takes does not say it either. Without real accounts the route does not exist (404): the
 * demo cannot know. Nothing is stored or logged. 502 when the database does not answer within `DATABASE_MS`.
 */
export async function GET(request: Request) {
  if (!supabaseEnabled) return answer(404, { error: "notFound" });
  const verdict = ADDRESS_LIMIT.take(addressKey(requestPlace(request.headers).ip));
  if (!verdict.ok) return answer(429, { error: "tooManyRequests" }, retryHeaders(verdict));
  const name = normalizeUsername(new URL(request.url).searchParams.get("name") ?? "");
  const local = localUsernameStatus(name);
  if (local !== "ok") return answer(200, { status: local });
  const { data, error } = await anonServerSupabase().rpc("username_status", { candidate: name }).abortSignal(AbortSignal.timeout(DATABASE_MS));
  if (error || (data !== "ok" && data !== "usernameTaken" && data !== "reservedUsername" && data !== "invalidUsername")) return answer(502, { error: "unavailable" });
  if (data === "ok" && findPrepared({ email: "", username: name, locale: "de" }).kind === "reserved") return answer(200, { status: "usernameTaken" });
  return answer(200, { status: data });
}
