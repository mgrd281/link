import * as z from "zod";

import { routeUsername } from "@/features/bookings/server/create";
import { postOnly, visitorPost } from "@/features/bookings/server/guard";
import { normaliseEmail } from "@/features/bookings/server/normalise";
import { answer, failSafe, refuse, refusal } from "@/features/bookings/server/respond";
import { resendLink } from "@/features/bookings/server/visitor-calls";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.strictObject({ email: z.string().max(254) });

/**
 * "Schon gebucht? Link erneut senden" (ADR 0110 §9), scoped to this creator:
 *
 *   POST { email }   200 { ok: true }   — always, whether or not there are bookings with that address
 *
 * One e-mail lists the address's upcoming and recent bookings with this creator (B5 sends it; until then the row waits,
 * claimed and unsent). The limits are the database's (3 per address and account a day, 10 per IP key an hour), every
 * attempt counted, matched or not. During a rotation the previous secret's key is asked too, so bookings made before
 * it are found.
 */
export async function POST(request: Request, { params }: { params: Promise<{ username: string }> }) {
  const call = await visitorPost(request, "link");
  if (call instanceof Response) return call;
  const username = routeUsername((await params).username);
  if (username === null) return refuse(refusal(404, "notFound"));
  const parsed = body.safeParse(call.body);
  if (!parsed.success || normaliseEmail(parsed.data.email) === null) return refuse(refusal(400, "invalid", { field: "email" }));
  const email = parsed.data.email;
  return failSafe("link", async () => {
    const outcome = await resendLink(call, username, email);
    return outcome.ok ? answer({ ok: true }) : refuse(outcome);
  });
}

export function GET() {
  return postOnly();
}
