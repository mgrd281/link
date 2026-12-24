import { after } from "next/server";
import * as z from "zod";

import { revalidateCreatorPages, usernameOf } from "@/features/creator/revalidate";
import { addressKey, MINUTE, rateLimit, retryHeaders, valueKey, type Verdict } from "@/lib/rate-limit";
import { requestPlace } from "@/lib/request-context";
import { requireUser } from "@/lib/server/user";
import type { Db } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };
const body = z.object({ previous: z.string().max(64).optional(), late: z.boolean().optional() });

/**
 * A word follows a quiet moment of 3 s (features/account/visitor-news.ts), so who types for an hour sends 20 a minute at
 * most; switches go at once, one after the other. 30 per account and 180 per client address (room for a shared one) a
 * minute; the address first, before Auth is asked. Past it the dashboard waits as long as `Retry-After` says and then
 * sends its last word, which covers everything saved before it.
 */
const ADDRESS_LIMIT = rateLimit({ name: "revalidate-address", max: 180, windowMs: MINUTE });
const ACCOUNT_LIMIT = rateLimit({ name: "revalidate-account", max: 30, windowMs: MINUTE });
const tooMany = (verdict: Extract<Verdict, { ok: false }>) => Response.json({ ok: false, error: "tooManyRequests" }, { status: 429, headers: retryHeaders(verdict) });

/** When the copies are dropped once more for a save that was still on its way: it has landed or failed by then. */
export const LATE = 4_000;

/** `previous` is nobody else's address: the account's own one from before, free since, or the one it has (checked as the user). */
async function theirs(db: Db, previous: string): Promise<boolean> {
  try {
    const { data } = await db.rpc("username_status", { candidate: previous });
    return data === "ok";
  } catch {
    return false;
  }
}

/**
 * "What visitors get of my page has changed": the browser saves the page and changes its address itself, under
 * row-level security, so the server learns of it here. Drops the kept copies of the signed-in account's page: the page,
 * every project page (removed and renamed ones too), the media kit and their link previews all carry its mark
 * (features/creator/page-tag.ts), so nothing but the address is read.
 *
 * - `previous`: the address it had before a move. It comes from the browser, so it counts only while nobody else has it.
 * - `late`: the dashboard was closed or hidden with a save still on its way; the copies are dropped now and a moment later
 *   again.
 */
export async function POST(request: Request) {
  const byAddress = ADDRESS_LIMIT.take(addressKey(requestPlace(request.headers).ip));
  if (!byAddress.ok) return tooMany(byAddress);
  const input = body.safeParse(await request.json().catch(() => ({})));
  if (!input.success) return Response.json({ ok: false, error: "invalid" }, { status: 400, headers: noStore });
  // A session ended elsewhere still saves until its token runs out, and visitors get that.
  const signedIn = await requireUser(request, { ends: "withToken" });
  if (signedIn instanceof Response) return signedIn;
  const byAccount = ACCOUNT_LIMIT.take(valueKey("account", signedIn.user.id));
  if (!byAccount.ok) return tooMany(byAccount);
  const { previous, late } = input.data;
  const username = await usernameOf(signedIn.db, signedIn.user.id);
  // Nothing was dropped: the dashboard says it again later.
  if (username === null) return Response.json({ ok: false, error: "unavailable" }, { status: 503, headers: noStore });
  revalidateCreatorPages([username, previous && (await theirs(signedIn.db, previous)) ? previous : null]);
  if (late === true) {
    after(async () => {
      await new Promise((resolve) => setTimeout(resolve, LATE));
      revalidateCreatorPages([username]);
    });
  }
  return Response.json({ ok: true }, { headers: noStore });
}
