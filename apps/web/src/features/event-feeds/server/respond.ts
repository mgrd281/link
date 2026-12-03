import "server-only";

import { retryHeaders, type Verdict } from "@/lib/rate-limit";
import { readBody } from "@/lib/server/read-body";
import { missingInDatabase } from "@/lib/supabase/missing";

import type { FeedApiError } from "../types";

import type { QuotaAnswer } from "./quota";

/**
 * Tour dates from ticket providers (ADR 0104): the answers the three dashboard routes share (spec §5.4). Every answer is
 * JSON and `no-store`; a refusal is `{ ok: false, error }` with a FeedApiError, and nothing in it comes from the
 * provider or the database (no address, no key, no message).
 */

export const noStore = { "Cache-Control": "no-store" } as const;

export const answer = (body: object, status = 200, headers: Readonly<Record<string, string>> = {}) => Response.json(body, { status, headers: { ...noStore, ...headers } });

export const refuse = (error: FeedApiError, status: number, extra: object = {}, headers: Readonly<Record<string, string>> = {}) => answer({ ok: false, error, ...extra }, status, headers);

/** A demo build has no such route: 404 with no body. */
export const absent = () => new Response(null, { status: 404, headers: noStore });

/** An in-route limit was reached (lib/rate-limit.ts). */
export const rateLimited = (verdict: Extract<Verdict, { ok: false }>) => refuse("rateLimited", 429, {}, retryHeaders(verdict));

/** Whole seconds until the next UTC day, when the quota shares and the account's day start again (at least 1). */
export function secondsToNextUtcDay(now: number = Date.now()): number {
  const next = new Date(now);
  next.setUTCHours(24, 0, 0, 0);
  return Math.max(1, Math.ceil((next.getTime() - now) / 1000));
}

/** A quota take that was refused: the share is spent (503 `quota`), or the account's day (429 `accountQuota`). */
export function quotaRefusal(taken: Exclude<QuotaAnswer, "ok">): Response {
  if (taken === "quota") return refuse("quota", 503);
  const wait = secondsToNextUtcDay();
  return refuse("accountQuota", 429, { retryAfter: wait }, { "Retry-After": String(wait) });
}

/** A database call failed: 503 `unavailable` while the hosted database lacks the migration, else 502 `failed`. */
export const databaseRefusal = (error: { code?: string | undefined; message?: string | undefined }) => (missingInDatabase(error) ? refuse("unavailable", 503) : refuse("failed", 502));

/** The parsed JSON body of at most `max` bytes, or undefined when it is larger or no JSON. */
export async function readJson(request: Request, max: number): Promise<unknown> {
  const raw = await readBody(request, max);
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}
