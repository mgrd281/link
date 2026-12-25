import { after } from "next/server";

import { bookingRoutesOn } from "@/features/bookings/server/guard";
import { projectSlugsOf, revalidateCreatorPages, usernameOf } from "@/features/creator/revalidate";
import { releaseDomain, verifiedDomainOf } from "@/features/custom-domains/server/release";
import { removeAccountFiles } from "@/lib/server/storage-purge";
import { requireUser } from "@/lib/server/user";
import { siteUrl } from "@/lib/site-url";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

/**
 * Deletes the signed-in account (GDPR Art. 17): the database deletion runs as the user, then the
 * cached copies of their public page and its project pages are dropped (so the next visit to an
 * address is a 404, not the old page once more), its own domain leaves the Vercel project (ADR 0125) and every file of
 * the account leaves Storage (page pictures, order photos, delivered story pictures). A file that cannot be removed now waits in the deletion queue; the
 * account is gone either way.
 *
 * Bookings (ADR 0110 §12, EG19): the route sends nothing itself, however many future bookings the account has. The
 * database trigger `booking_profile_deleted` has already queued each visitor's cancellation in the outbox (with its
 * own snapshot, since the account's rows go with the deletion); the outbox job sends them, and the route only wakes it
 * in `after()` (phase B5) while bookings are on: a POST to `/api/maintenance/bookings`, which answers 202 at once. It
 * wakes the canonical site's job (`siteUrl()`, where pg_cron's Vault entry points), and only when this request came to
 * that site: a preview sharing the hosted database never runs the shared outbox with its own reminders switch and its
 * own address in the manage links (B5 review R10). It sends BOOKING_WORKER_SECRET, which opens the booking jobs only,
 * or MAINTENANCE_SECRET where that is not set.
 */
export async function POST(request: Request) {
  const signedIn = await requireUser(request);
  if (signedIn instanceof Response) return signedIn;
  // Read before the deletion: afterwards nothing says which address the page and its projects had.
  const username = await usernameOf(signedIn.db, signedIn.user.id);
  const slugs = await projectSlugsOf(signedIn.db, signedIn.user.id);
  const domain = await verifiedDomainOf(signedIn.db, signedIn.user.id);
  const { error } = await signedIn.db.rpc("delete_my_account");
  if (error) return Response.json({ ok: false, error: "serverError" }, { status: 500, headers: noStore });
  revalidateCreatorPages([username], slugs);
  // Its own domain (ADR 0125) leaves the Vercel project too; the row went with the account.
  await releaseDomain(domain);
  if (bookingRoutesOn()) {
    // Wake the bookings job's own route (202 at once; it runs in that function's 60 s), never the job in this one.
    const origin = siteUrl().origin;
    const secret = [process.env.BOOKING_WORKER_SECRET, process.env.MAINTENANCE_SECRET].find((value) => value !== undefined && value !== "") ?? "";
    if (secret !== "" && new URL(request.url).origin === origin) {
      after(async () => {
        await fetch(`${origin}/api/maintenance/bookings`, { method: "POST", headers: { authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(5000) }).catch(() => undefined);
      });
    }
  }
  try {
    await removeAccountFiles(signedIn.user.id);
  } catch {
    // Even the queue could not be written: the account is deleted; the files are left for the team to purge.
  }
  return Response.json({ ok: true }, { headers: noStore });
}
