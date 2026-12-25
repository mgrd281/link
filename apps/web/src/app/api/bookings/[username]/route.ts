import { createBooking, createdBody } from "@/features/bookings/server/create";
import { postOnly, visitorPost } from "@/features/bookings/server/guard";
import { answer, failSafe, refuse } from "@/features/bookings/server/respond";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * A visitor's booking (ADR 0110 §5, §8), JSON for the island; B4's no-JavaScript form posts to the flow's server action,
 * which runs the same create code (features/bookings/server/create.ts).
 *
 *   POST { optionId, serviceId?, startsAt, name, email, phone?, address?, note?, locale?, timeZone?, agreed?, early?,
 *          idempotencyKey, formStart?, homepage? }
 *   201 { ok, booking: { reference, status, startsAt, endsAt, expiresAt }, manageToken, receipt }   (200: a retry)
 *
 * Refusals (ADR §5's map): 400 `invalid` (+ field), 403 `forbidden` (another origin, a blocked address), 404, 409
 * `taken|busy|closed|cap|notice|window` + the three nearest free times, 409 `changed` (a paid offer is not the one the
 * page showed), 410 `service|option`, 413 `tooLarge`, 422 `key_reuse`, 423 `unavailable`, 429 `limit` (+ reason) or
 * `rateLimited` with Retry-After, 503 `busy_retry` with Retry-After: 2 or `unavailable`, 502 `failed`. Off until live:
 * 404 without real accounts or the flag.
 */
export async function POST(request: Request, { params }: { params: Promise<{ username: string }> }) {
  const call = await visitorPost(request, "create");
  if (call instanceof Response) return call;
  const { username } = await params;
  return failSafe("create", async () => {
    const outcome = await createBooking({ client: call.client, secrets: call.secrets, username, body: call.body, ip: call.place.ip, now: call.now });
    return outcome.ok ? answer(createdBody(outcome), outcome.status) : refuse(outcome);
  });
}

export function GET() {
  return postOnly();
}
