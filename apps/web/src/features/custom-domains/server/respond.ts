import "server-only";

import { retryHeaders, type Verdict } from "@/lib/rate-limit";
import { readBody } from "@/lib/server/read-body";

import type { HostnameProblem } from "../hostname";
import type { DomainApiError } from "../types";

/**
 * Custom domains (ADR 0125): the answers of /api/domains and /api/domains/check. JSON and `no-store`; a refusal is
 * `{ ok: false, error }` and never carries anything Vercel, the DNS or the database said.
 */

const noStore = { "Cache-Control": "no-store" } as const;

export const answer = (body: object, status = 200, headers: Readonly<Record<string, string>> = {}) => Response.json(body, { status, headers: { ...noStore, ...headers } });

export const refuse = (error: DomainApiError, status: number, problem?: HostnameProblem, headers: Readonly<Record<string, string>> = {}) =>
  answer({ ok: false, error, ...(problem ? { problem } : {}) }, status, headers);

/** A demo build has no such route: 404 with no body. */
export const absent = () => new Response(null, { status: 404, headers: noStore });

export const rateLimited = (verdict: Extract<Verdict, { ok: false }>) => refuse("rateLimited", 429, undefined, retryHeaders(verdict));

/** The parsed JSON body of at most `max` bytes, or undefined. */
export async function readJson(request: Request, max: number): Promise<unknown> {
  const raw = await readBody(request, max);
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}
