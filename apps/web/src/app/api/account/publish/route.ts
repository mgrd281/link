import * as z from "zod";

import { isBlocked } from "@/features/account/server/auth";
import { projectSlugs, revalidateCreatorPages } from "@/features/creator/revalidate";
import { readRelease } from "@/features/publishing/server";
import { manualPublishingEnabled } from "@/lib/flags";
import { addressKey, MINUTE, rateLimit, retryHeaders, valueKey, type Verdict } from "@/lib/rate-limit";
import { requestPlace } from "@/lib/request-context";
import { readBody } from "@/lib/server/read-body";
import { requireUser } from "@/lib/server/user";
import { supabaseEnabled } from "@/lib/supabase/config";
import { serviceSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };
const answer = (body: object, status = 200) => Response.json(body, { status, headers: noStore });

/**
 * Publishing is one deliberate tap, and each publish drops the cached public page: 10 calls per account and 60 per
 * client address (room for a shared address) a minute. The address limit comes first, before Auth is asked.
 */
const ADDRESS_LIMIT = rateLimit({ name: "publish-address", max: 60, windowMs: MINUTE });
const ACCOUNT_LIMIT = rateLimit({ name: "publish-account", max: 10, windowMs: MINUTE });
const tooMany = (verdict: Extract<Verdict, { ok: false }>) => Response.json({ ok: false, error: "tooManyRequests" }, { status: 429, headers: retryHeaders(verdict) });

/** A method this route does not take, OPTIONS included (no browser preflight is served): 405 with `no-store`. */
const notAllowed = () => new Response(null, { status: 405, headers: { ...noStore, Allow: "POST" } });
export { notAllowed as GET, notAllowed as PUT, notAllowed as PATCH, notAllowed as DELETE, notAllowed as OPTIONS };

/** The body is one small object; anything larger is refused before it is read whole. */
const MAX_BODY = 1024;

/** `expected` is the page's version (`sites.updated_at`) as the store last saved it: needed to publish or stop. */
const bodySchema = z
  .object({ action: z.enum(["start", "publish", "stop"]), expected: z.string().min(1).max(64).optional() })
  .refine((body) => body.action === "start" || body.expected !== undefined, { path: ["expected"] });

/** A database function this database does not have yet (PostgREST's "not found", Postgres' "undefined function"). */
const missingFunction = (code: string) => code === "PGRST202" || code === "42883";
/** Postgres refused `expected` as a time: it is no version the store ever received. */
const notATime = (code: string) => code === "22007" || code === "22008";

/**
 * Manual publishing (ADR 0098): the owner's three actions on the published copy of their page.
 *
 *   POST { action: "start" }                       manual publishing on; visitors keep the page as it is saved now
 *   POST { action: "publish", expected }           the saved page, as the owner saw it, goes public
 *   POST { action: "stop", expected }              manual publishing off; the saved page is public again
 *   200  { ok: true, publishedAt }                 the release's time (null after "stop")
 *
 * - Bearer only (`requireUser`); the functions run as the account, which may write its release only through them.
 *   401 for a token Supabase Auth turned down, 503 when Auth could not check it.
 * - `expected` is an opaque version string, sent back to the database exactly as received (ADR 0088). A version that
 *   moved on is 409 `stale` with the current `updatedAt` (a hint only); nothing is published.
 * - 409 `unavailable` without real accounts, without the build flag, without the server's key or on a database without
 *   the functions; 409 `notManual` (no release to publish or stop) and `notReady` (the welcome flow is not finished);
 *   403 `suspended` or `blocked` (the address); 404 `notFound`; 400/413/422 for a body that is no JSON, too large or not
 *   one of the above; 429 with `Retry-After` past the limits; 502 when the database could not be read or answered
 *   otherwise.
 * - A publish and a stop drop the cached public page, its media kit and every project page of both copies (read
 *   before the action: afterwards the earlier release is gone), so visitors see the change at once. A start changes
 *   nothing visitors see and drops nothing.
 */
export async function POST(request: Request) {
  const serviceKey = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!supabaseEnabled || !manualPublishingEnabled || !serviceKey) return answer({ ok: false, error: "unavailable" }, 409);
  const place = requestPlace(request.headers);
  const byAddress = ADDRESS_LIMIT.take(addressKey(place.ip));
  if (!byAddress.ok) return tooMany(byAddress);
  const signedIn = await requireUser(request, { outage: "unavailable" });
  if (signedIn instanceof Response) return signedIn;
  const byAccount = ACCOUNT_LIMIT.take(valueKey("account", signedIn.user.id));
  if (!byAccount.ok) return tooMany(byAccount);
  // As at sign-in and in the hand-off: nothing is changed from a blocked address.
  if (await isBlocked(serviceSupabase(), place)) return answer({ ok: false, error: "blocked" }, 403);

  const raw = await readBody(request, MAX_BODY);
  if (raw === null) return answer({ ok: false, error: "tooLarge", max: MAX_BODY }, 413);
  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    return answer({ ok: false, error: "invalidJson" }, 400);
  }
  const parsed = bodySchema.safeParse(input);
  if (!parsed.success) return answer({ ok: false, error: "invalidBody", path: parsed.error.issues[0]?.path.join(".") ?? "" }, 422);
  const { action, expected } = parsed.data;

  const { user, db } = signedIn;
  const { data: profile, error: profileError } = await db.from("profiles").select("status, username").eq("id", user.id).maybeSingle();
  // A failed read says nothing about the account: never the final-sounding "notFound" for it.
  if (profileError) return answer({ ok: false, error: "serverError" }, 502);
  if (!profile) return answer({ ok: false, error: "notFound" }, 404);
  if (profile.status !== "active") return answer({ ok: false, error: "suspended" }, 403);

  // The project addresses of both copies, before the action changes either: a publish replaces the release, a stop
  // deletes it. A release that cannot be read adds none; the page's own addresses are dropped either way.
  let slugs: string[] = [];
  if (action !== "start") {
    const { data: site, error: siteError } = await db.from("sites").select("page").eq("profile_id", user.id).maybeSingle();
    if (siteError) return answer({ ok: false, error: "serverError" }, 502);
    const release = await readRelease(db, user.id);
    slugs = [...projectSlugs(site?.page), ...(release.state === "release" ? projectSlugs(release.page) : [])];
  }

  const { data, error } =
    action === "start"
      ? await db.rpc("start_manual_publishing")
      : action === "publish"
        ? await db.rpc("publish_my_page", { expected: expected ?? "" })
        : await db.rpc("stop_manual_publishing", { expected: expected ?? "" });
  if (error) {
    const message = error.message;
    if (message.includes("linkyo:stale")) {
      const { data: current, error: versionError } = await db.from("sites").select("updated_at").eq("profile_id", user.id).maybeSingle();
      return answer({ ok: false, error: "stale", updatedAt: versionError ? null : (current?.updated_at ?? null) }, 409);
    }
    if (message.includes("linkyo:notManual")) return answer({ ok: false, error: "notManual" }, 409);
    if (message.includes("linkyo:notReady")) return answer({ ok: false, error: "notReady" }, 409);
    if (message.includes("linkyo:notFound")) return answer({ ok: false, error: "notFound" }, 404);
    if (error.code === "42501") return answer({ ok: false, error: "suspended" }, 403);
    if (missingFunction(error.code)) return answer({ ok: false, error: "unavailable" }, 409);
    if (notATime(error.code)) return answer({ ok: false, error: "invalidBody", path: "expected" }, 422);
    return answer({ ok: false, error: "serverError" }, 502);
  }

  // The database changed what visitors see: drop the cache whatever the answer looks like.
  if (action !== "start") revalidateCreatorPages([profile.username], slugs);
  if (action === "stop") return answer({ ok: true, publishedAt: null });
  const publishedAt = typeof data === "object" && data !== null && !Array.isArray(data) ? data.publishedAt : undefined;
  if (typeof publishedAt !== "string") return answer({ ok: false, error: "serverError" }, 502);
  return answer({ ok: true, publishedAt });
}
