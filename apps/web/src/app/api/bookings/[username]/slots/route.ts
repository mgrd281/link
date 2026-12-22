import { daysOf, offersOption, readAvailability, readDay, MAX_RANGE_DAYS } from "@/features/bookings/server/availability";
import { scheduleCalendarRefresh } from "@/features/bookings/server/calendars";
import { routeUsername } from "@/features/bookings/server/create";
import { visitorCall } from "@/features/bookings/server/guard";
import { answer, databaseRefusal, failSafe, refuse, refusal } from "@/features/bookings/server/respond";
import { addDays } from "@/lib/time/zoned";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** The answer takes a fraction of a second; the read of old calendars after it (`scheduleCalendarRefresh`) the rest. */
export const maxDuration = 30;

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The free times of one option for the island's week changes (ADR 0110 §8):
 *
 *   GET ?option=<id>&from=YYYY-MM-DD&days=7   200 { ok, timeZone, option, from, days: DaySlots[] }   (no-store)
 *
 * `from` is a date in the creator's zone, `days` 1–31 (7 when left out). 400 `invalid` (+ field), 404 (no account or
 * no public page), 410 `option` (the option is gone), 423 `unavailable` (no offer), 429 `rateLimited` (20 a minute per
 * address), 503 `busy_retry` / `unavailable`, 502 `failed`.
 *
 * It never fetches a calendar (§13): the times are judged against the last copy of the creator's connected ones, and an
 * old copy is read again after the answer has gone.
 */
export async function GET(request: Request, { params }: { params: Promise<{ username: string }> }) {
  const call = visitorCall(request, "slots");
  if (call instanceof Response) return call;
  const username = routeUsername((await params).username);
  if (username === null) return refuse(refusal(404, "notFound"));
  const query = new URL(request.url).searchParams;
  const option = query.get("option") ?? "";
  if (!GUID.test(option)) return refuse(refusal(400, "invalid", { field: "option" }));
  const from = readDay(query.get("from"));
  if (from === null) return refuse(refusal(400, "invalid", { field: "from" }));
  const daysText = query.get("days") ?? "7";
  const days = /^\d{1,2}$/.test(daysText) ? Number(daysText) : 0;
  if (days < 1 || days > MAX_RANGE_DAYS) return refuse(refusal(400, "invalid", { field: "days" }));
  return failSafe("slots", async () => {
    const read = await readAvailability(call.client, username, from, addDays(from, days - 1));
    if (read.kind === "error") return refuse(databaseRefusal(read.error, call.now));
    if (read.kind === "none") {
      // No offer on a public page (423), or no public page at all (404).
      const { data, error } = await call.client.rpc("public_page", { handle: username });
      if (error) return refuse(databaseRefusal(error, call.now));
      return refuse(data === null ? refusal(404, "notFound") : refusal(423, "unavailable"));
    }
    const id = option.toLowerCase();
    if (!offersOption(read.rows, id)) return refuse(refusal(410, "option"));
    scheduleCalendarRefresh(username, read.rows);
    return answer({ ok: true, timeZone: read.rows.timeZone, option: id, from, days: daysOf(read.rows, id, from, days, call.now) });
  });
}
