import "server-only";

import { createHash } from "node:crypto";

import { parseUserAgent } from "@/features/account/device";
import { fromOwnPage, isBot, isPrefetch } from "@/features/analytics/filter";
import { errorReportsEnabled } from "@/lib/flags";
import { addressKey, MINUTE, rateLimit, retryHeaders } from "@/lib/rate-limit";
import { requestPlace } from "@/lib/request-context";
import { readBody } from "@/lib/server/read-body";
import { supabaseEnabled } from "@/lib/supabase/config";
import { missingInDatabase } from "@/lib/supabase/missing";
import { serviceSupabase } from "@/lib/supabase/server";

import { scrubText } from "../scrub";
import { DIGEST, FRAMES, KINDS, NAME, ROUTES, type ClientErrorReport } from "../shape";

/** A full report is under 900 bytes; anything past this is not one of ours. */
export const MAX_BODY = 2048;
/** A page load sends at most five; 20 a minute leaves room for several tabs and a shared address. */
export const REPORT_LIMIT = rateLimit({ name: "client-error", max: 20, windowMs: MINUTE });
/** The database gets three seconds: a report is never worth a waiting function. */
const DATABASE_MS = 3000;

const NO_STORE = { "Cache-Control": "no-store" };
const nothing = () => new Response(null, { status: 204, headers: NO_STORE });

const KNOWN: ReadonlySet<string> = new Set([...ROUTES, "/app/*", "/admin/*"]);

/** The body as a report, scrubbed once more here: the browser's own scrubbing is a courtesy, never a guarantee. */
export function parseReport(text: string): ClientErrorReport | null {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const { k, n, m, s, p, l, d } = body as Record<string, unknown>;
  const kind = KINDS.find((one) => one === k);
  if (!kind || typeof m !== "string" || typeof p !== "string" || !KNOWN.has(p)) return null;
  return {
    k: kind,
    n: typeof n === "string" && NAME.test(n) ? n : "Error",
    m: scrubText(m),
    s: typeof s === "string" && FRAMES.test(s) ? s : "",
    p,
    l: l === "en" || l === "ar" ? l : "de",
    ...(typeof d === "string" && DIGEST.test(d) ? { d } : {}),
  };
}

/** What the database gets. The browser string is read for its family and the device class, then dropped. */
export function recordOf(report: ClientErrorReport, userAgent: string, commit: string | undefined) {
  const { type, browser } = parseUserAgent(userAgent);
  const release = /^[0-9a-f]{7}/.exec(commit ?? "")?.[0];
  return {
    signature: createHash("sha256").update([report.k, report.p, report.n, report.m, report.s.split("\n")[0]].join("\n")).digest("hex"),
    kind: report.k,
    route: report.p,
    name: report.n,
    message: report.m,
    stack: report.s,
    locale: report.l,
    browser,
    device: type,
    ...(report.d ? { digest: report.d } : {}),
    ...(release ? { release } : {}),
  };
}

/** The host the page was served from (the platform's forwarded host first), as in analytics' collect.ts. */
const hostOf = (request: Request) => request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;

/**
 * POST /api/client-error. 404 without the switch; 429 past the limit; else always 204 with nothing: stored, counted,
 * refused, a database without the table and a database that does not answer look the same. Reads and sets no cookie.
 */
export async function receive(request: Request): Promise<Response> {
  if (!errorReportsEnabled) return new Response(null, { status: 404, headers: NO_STORE });
  const { headers } = request;
  const verdict = REPORT_LIMIT.take(addressKey(requestPlace(headers).ip));
  if (!verdict.ok) return new Response(null, { status: 429, headers: retryHeaders(verdict) });
  if (!supabaseEnabled) return nothing();
  const userAgent = headers.get("user-agent") ?? "";
  if (!fromOwnPage(headers, hostOf(request)) || isPrefetch(headers) || isBot(userAgent)) return nothing();
  if (headers.get("sec-gpc")?.trim() === "1" || headers.get("dnt")?.trim() === "1") return nothing();
  try {
    const report = parseReport((await readBody(request, MAX_BODY)) ?? "");
    if (!report) return nothing();
    const { error } = await serviceSupabase()
      .rpc("client_error_record", { report: recordOf(report, userAgent, process.env.VERCEL_GIT_COMMIT_SHA) })
      .abortSignal(AbortSignal.timeout(DATABASE_MS));
    // A database without the table (the hosted one before its migration) stores nothing.
    if (error && !missingInDatabase(error)) console.error("client-error: not stored", error.code);
  } catch {
    // Never the error itself: it could quote what was sent.
    console.error("client-error: not stored");
  }
  return nothing();
}
