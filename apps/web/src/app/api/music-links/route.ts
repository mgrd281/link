import * as z from "zod";

import { absent, answer, rateLimited, readJson } from "@/features/event-feeds/server/respond";
import { musicAvailability, musicProviders } from "@/features/music-links/server/provider";
import { resolveMusicLink } from "@/features/music-links/server/resolve";
import type { MusicAvailability, MusicLookupError, MusicLookupResult } from "@/features/music-links/types";
import { addressKey, MINUTE, rateLimit, valueKey } from "@/lib/rate-limit";
import { requestPlace } from "@/lib/request-context";
import { requireUser } from "@/lib/server/user";
import { supabaseEnabled } from "@/lib/supabase/config";

export const runtime = "nodejs";
/** The lookup gives up after 15 s whatever the stores do (resolve.ts); this leaves room to answer. */
export const maxDuration = 20;

/**
 * The smart music link (ADR 0123): the music block's sheet asks which stores this server searches, and for
 * the same release on other stores. At edit time only; creator pages never call it.
 *
 *   GET                                     200 { ok, ...MusicAvailability }
 *   POST { url, artist? }                   200 { ok, ...MusicLookupResult }
 *
 * - Bearer only (`requireUser`); 404 in a demo build (the sheet uses its sample there).
 * - 20 lookups per account and 40 per client address in 10 minutes (each asks up to five stores), 429 `rateLimited`.
 * - MUSIC_LOOKUP=off: 503 `unavailable`. A link we cannot use: 400 `invalid`, `shortLink`, `notRelease`,
 *   `unsupportedLink`, `sourceOff`, `needArtist` (with `store`). The release unknown to its store: 404 `notFound`;
 *   its store not answering: 502 `failed`.
 * - The stores get the release's id, code, title and artist; never the creator, their account or their address.
 */
const ACCOUNT_LIMIT = rateLimit({ name: "music-links-account", max: 20, windowMs: 10 * MINUTE });
const ADDRESS_LIMIT = rateLimit({ name: "music-links-address", max: 40, windowMs: 10 * MINUTE });
/** Looking at the switches costs nothing outside; only a flood is refused. */
const STATUS_LIMIT = rateLimit({ name: "music-links-status", max: 120, windowMs: 10 * MINUTE });

const MAX_BODY = 4096;
const bodySchema = z.object({ url: z.string().trim().min(1).max(2048), artist: z.string().max(120).optional() });

const STATUS: Readonly<Record<MusicLookupError, number>> = {
  invalid: 400,
  shortLink: 400,
  notRelease: 400,
  unsupportedLink: 400,
  sourceOff: 400,
  needArtist: 400,
  notFound: 404,
  failed: 502,
  unavailable: 503,
  rateLimited: 429,
  unauthorized: 401,
  offline: 503,
};

/** A refusal: `{ ok: false, error }` (and the store the link is from), nothing from the store itself. */
const refuse = (error: MusicLookupError, extra: { store?: string } = {}) => answer({ ok: false, error, ...extra }, STATUS[error]);

export async function GET(request: Request) {
  if (!supabaseEnabled) return absent();
  const signedIn = await requireUser(request);
  if (signedIn instanceof Response) return signedIn;
  const byAccount = STATUS_LIMIT.take(valueKey("account", signedIn.user.id));
  if (!byAccount.ok) return rateLimited(byAccount);
  const setup = musicProviders();
  if (!setup) return refuse("unavailable");
  return answer({ ok: true, ...musicAvailability(setup) } satisfies { ok: true } & MusicAvailability);
}

export async function POST(request: Request) {
  if (!supabaseEnabled) return absent();
  const signedIn = await requireUser(request);
  if (signedIn instanceof Response) return signedIn;
  const byAccount = ACCOUNT_LIMIT.take(valueKey("account", signedIn.user.id));
  if (!byAccount.ok) return rateLimited(byAccount);
  const byAddress = ADDRESS_LIMIT.take(addressKey(requestPlace(request.headers).ip));
  if (!byAddress.ok) return rateLimited(byAddress);

  const setup = musicProviders();
  if (!setup) return refuse("unavailable");
  const body = bodySchema.safeParse(await readJson(request, MAX_BODY));
  if (!body.success) return refuse("invalid");

  const outcome = await resolveMusicLink({ url: body.data.url, ...(body.data.artist ? { artist: body.data.artist } : {}) }, setup, request.signal);
  if (!outcome.ok) return refuse(outcome.error, outcome.store ? { store: outcome.store } : {});
  return answer({ ok: true, ...outcome.result } satisfies { ok: true } & MusicLookupResult);
}
