import { exampleFlow, isExampleFlow } from "@/features/bookings/examples";
import { isPreviewFlow, previewFlow } from "@/features/bookings/previews";
import { daysOf, offersOption, readDay, MAX_RANGE_DAYS } from "@/features/bookings/server/availability";
import { absent, answer, refuse, refusal } from "@/features/bookings/server/respond";
import { bookingsEnabled } from "@/lib/flags";
import { addDays } from "@/lib/time/zoned";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * An example flow's free times for its island's week and month changes (ADR 0110 §16, plan B4 item 3): the same answer
 * as `/api/bookings/<username>/slots`, computed from the example's fictional hours (features/bookings/examples.ts), so
 * an example sends nothing to the booking routes. A booking preview's (features/bookings/previews.ts) come from the
 * business's own opening hours alone. GET only, `no-store`; 404 with bookings off or for any other page.
 *
 *   GET ?option=<id>&from=YYYY-MM-DD&days=7   200 { ok, timeZone, option, from, days: DaySlots[] }
 */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!bookingsEnabled || !(isExampleFlow(slug) || isPreviewFlow(slug))) return absent();
  // A preview's ids are the same in every language, so its rows need none.
  const flow = isPreviewFlow(slug) ? previewFlow(slug, "de", "", null) : exampleFlow(slug, "", null);
  if (!flow) return absent();
  const query = new URL(request.url).searchParams;
  const option = (query.get("option") ?? "").toLowerCase();
  if (!GUID.test(option)) return refuse(refusal(400, "invalid", { field: "option" }));
  const from = readDay(query.get("from"));
  if (from === null) return refuse(refusal(400, "invalid", { field: "from" }));
  const daysText = query.get("days") ?? "7";
  const days = /^\d{1,2}$/.test(daysText) ? Number(daysText) : 0;
  if (days < 1 || days > MAX_RANGE_DAYS) return refuse(refusal(400, "invalid", { field: "days" }));
  const rows = flow.rows(from, addDays(from, days - 1));
  if (!offersOption(rows, option)) return refuse(refusal(410, "option"));
  return answer({ ok: true, timeZone: rows.timeZone, option, from, days: daysOf(rows, option, from, days, new Date()) });
}
