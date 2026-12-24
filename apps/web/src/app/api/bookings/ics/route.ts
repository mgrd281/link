import * as z from "zod";

import { postOnly, visitorPost } from "@/features/bookings/server/guard";
import { inviteWords, visitorInvite, type InviteLocale } from "@/features/bookings/server/invite";
import { authoriseToken, isRefusal } from "@/features/bookings/server/manage";
import { databaseRefusal, failSafe, noStore, refuse, refusal } from "@/features/bookings/server/respond";
import { manageToken } from "@/features/bookings/server/tokens";
import { isManageRow, stillOpens } from "@/features/bookings/server/view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ token: z.string().max(80) });

/**
 * "Zum Kalender hinzufügen" for Apple and every other calendar (ADR 0110 §9, §13): a form on the success view and the
 * manage page POSTs the manage token in its body (form-encoded without JavaScript, or JSON), and the answer is the
 * visitor's copy of the invite as an attachment, `no-store`. There is no GET address: the file holds the manage link,
 * and an address would put it in logs and histories. Only a confirmed booking has a file (409 `state` otherwise: a
 * request or a hold is no appointment yet); a wrong token is a 404.
 */
export async function POST(request: Request) {
  const call = await visitorPost(request, "ics");
  if (call instanceof Response) return call;
  const parsed = body.safeParse(call.body);
  if (!parsed.success) return refuse(refusal(400, "invalid", { field: "token" }));
  return failSafe("ics", async () => {
    const booking = await authoriseToken(call, parsed.data.token);
    if (isRefusal(booking)) return refuse(booking);
    const { data, error } = await call.client.rpc("booking_for_manage", { manage_id: booking.id, manage_version: booking.version });
    if (error) return refuse(databaseRefusal(error, call.now));
    if (!isManageRow(data) || !stillOpens(data, call.now)) return refuse(refusal(404, "notFound"));
    if (data.status !== "confirmed" || !data.visitor.email) return refuse(refusal(409, "state"));
    const sender = process.env.BOOKING_EMAIL_FROM?.trim() ?? "";
    if (sender === "") {
      console.error("bookings: BOOKING_EMAIL_FROM is not set");
      return refuse(refusal(503, "unavailable"));
    }
    const locale: InviteLocale = data.visitor.locale === "en" || data.visitor.locale === "ar" ? data.visitor.locale : "de";
    const file = visitorInvite({
      row: data,
      token: manageToken(call.secrets, data.id, data.token_version),
      sender,
      now: call.now,
      words: await inviteWords(locale),
    });
    return new Response(file, {
      status: 200,
      headers: {
        ...noStore,
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": `attachment; filename="${data.reference}.ics"`,
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}

export function GET() {
  return postOnly();
}
