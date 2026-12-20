import { z } from "zod";

import { routeUsername } from "@/features/bookings/server/create";
import { postOnly, visitorPost } from "@/features/bookings/server/guard";
import { answer, databaseRefusal, failSafe, refuse, refusal } from "@/features/bookings/server/respond";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.strictObject({ key: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i) });

/**
 * The success view's question "has the e-mail gone out?" (ADR 0110 §4, §8; EW19, EG6), and the island's question after
 * a lost answer. The idempotency key travels in the body, never in an address, so it reaches no request log.
 *
 *   POST { key }   200 { ok, status, mail }   (mail: queued | accepted | failed, or null before any first send)
 *
 * Only for a booking of this creator (`booking_status` is scoped to the handle); never an address, a provider id or a
 * receipt. 404 for an unknown key; GET answers 405.
 */
export async function POST(request: Request, { params }: { params: Promise<{ username: string }> }) {
  const call = await visitorPost(request, "status");
  if (call instanceof Response) return call;
  const username = routeUsername((await params).username);
  if (username === null) return refuse(refusal(404, "notFound"));
  const parsed = body.safeParse(call.body);
  if (!parsed.success) return refuse(refusal(400, "invalid", { field: "key" }));
  return failSafe("status", async () => {
    const { data, error } = await call.client.rpc("booking_status", { handle: username, request_key: parsed.data.key.toLowerCase() });
    if (error) return refuse(databaseRefusal(error, call.now));
    const found = typeof data === "object" && data !== null && !Array.isArray(data) ? (data as { status?: unknown; mail?: unknown }) : null;
    if (found === null || typeof found.status !== "string") return refuse(refusal(404, "notFound"));
    return answer({ ok: true, status: found.status, mail: typeof found.mail === "string" ? found.mail : null });
  });
}

export function GET() {
  return postOnly();
}
