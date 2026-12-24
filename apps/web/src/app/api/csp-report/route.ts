import { violation } from "@/lib/csp";
import { addressKey, MINUTE, rateLimit, retryHeaders } from "@/lib/rate-limit";
import { requestPlace } from "@/lib/request-context";
import { readBody } from "@/lib/server/read-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * A report is well under 2 KB; a batch of the Reporting API holds several. Up to 64 KB is read, and
 * at most the first MAX_LINES reports of it are logged: with the limit below, one address can write
 * at most 600 short lines a minute.
 */
const MAX_BODY = 64 * 1024;
const MAX_LINES = 10;
/** A page with many violations sends one report each: 60 requests per address a minute. */
const REPORT_LIMIT = rateLimit({ name: "csp-report", max: 60, windowMs: MINUTE });

/** Whether a report is about a page of this website: its address (`reportedPlace`) has the request's own host. */
function aboutOwnPage(page: string, request: Request): boolean {
  const { headers } = request;
  const own = (headers.get("x-forwarded-host") ?? headers.get("host") ?? new URL(request.url).host).toLowerCase();
  return URL.canParse(page) && new URL(page).host === own;
}

const done = () => new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });

/**
 * Collects Content-Security-Policy reports (ADR 0090-csp-and-limits). Logs one short line per
 * violation (the directive, whether it was blocked or only reported, what, on which page; never a query string, never the
 * reporter's address) and stores nothing. No cookie is read or set. Always 204, or 429 past its limit.
 *
 * A line is a hint, not proof: anyone can send a report. One about a page of another website, or about none, is dropped;
 * one that names a page of ours may still be made up, so look at the page before acting on a line. `mode=unknown`: the
 * browser does not say whether it blocked (older Safari); on an address whose policy is enforced it counts as blocked.
 */
export async function POST(request: Request) {
  const verdict = REPORT_LIMIT.take(addressKey(requestPlace(request.headers).ip));
  if (!verdict.ok) return new Response(null, { status: 429, headers: retryHeaders(verdict) });
  const raw = await readBody(request, MAX_BODY);
  if (raw === null) return done();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return done();
  }
  const reports = (Array.isArray(parsed) ? parsed : [parsed]).slice(0, MAX_LINES);
  for (const report of reports) {
    const found = violation(report);
    if (found && aboutOwnPage(found.page, request)) console.warn(`csp-report ${found.directive} mode=${found.mode} blocked=${found.blocked} page=${found.page}${found.source ? ` source=${found.source}` : ""}`);
  }
  return done();
}
