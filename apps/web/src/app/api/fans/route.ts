import { FAN_LIST_CAP } from "@/features/fans/limits";
import { parseCounts, type Fan, type FanList } from "@/features/fans/list";
import { fanListEnabled } from "@/features/fans/server/config";
import { missingFunction } from "@/features/fans/server/subscribe";
import { requireUser } from "@/lib/server/user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

/** Rows per read (the API's own ceiling, supabase/config.toml `max_rows`). */
const CHUNK = 1000;

/** A database without the fan list's migration: no table, no function. */
const missing = (error: { code?: string } | null) => missingFunction(error) || error?.code === "42P01" || error?.code === "PGRST205";

/**
 * The signed-in creator's fan list (ADR 0122): whether pages take sign-ups now, the cap, the numbers and every
 * confirmed fan (address, when, which block), newest first. Read as the creator (row-level security: their confirmed
 * rows only, and never a link's hash). The team never reads it here.
 */
export async function GET(request: Request) {
  const signedIn = await requireUser(request);
  if (signedIn instanceof Response) return signedIn;
  const { db } = signedIn;
  const counted = await db.rpc("my_fan_counts");
  if (counted.error) {
    if (missing(counted.error)) return Response.json({ available: false, cap: FAN_LIST_CAP, counts: parseCounts(null), fans: [] } satisfies FanList, { headers: noStore });
    return Response.json({ ok: false, error: "server" }, { status: 500, headers: noStore });
  }
  const fans: Fan[] = [];
  for (let from = 0; from < FAN_LIST_CAP; from += CHUNK) {
    const { data, error } = await db
      .from("fan_subscribers")
      .select("id, email, source_block, confirmed_at")
      .order("confirmed_at", { ascending: false })
      .order("id")
      .range(from, from + CHUNK - 1);
    if (error) return Response.json({ ok: false, error: "server" }, { status: 500, headers: noStore });
    for (const row of data) if (row.email && row.confirmed_at) fans.push({ id: row.id, email: row.email, confirmedAt: row.confirmed_at, source: row.source_block });
    if (data.length < CHUNK) break;
  }
  return Response.json({ available: fanListEnabled(), cap: FAN_LIST_CAP, counts: parseCounts(counted.data), fans } satisfies FanList, { headers: noStore });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Deletes one fan from the creator's list (`?id=`): the row and its address are gone at once. */
export async function DELETE(request: Request) {
  const signedIn = await requireUser(request);
  if (signedIn instanceof Response) return signedIn;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!UUID.test(id)) return Response.json({ ok: false, error: "invalid" }, { status: 400, headers: noStore });
  const { data, error } = await signedIn.db.from("fan_subscribers").delete().eq("id", id).select("id");
  if (error) return Response.json({ ok: false, error: "server" }, { status: 500, headers: noStore });
  return Response.json({ ok: true, deleted: data.length }, { headers: noStore });
}
