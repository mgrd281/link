import { after } from "next/server";

import { bookingRoutesOn } from "@/features/bookings/server/guard";
import { outboxEnv, runOutboxJob } from "@/features/bookings/server/outbox";
import { projectSlugsOf, revalidateCreatorPages, usernameOf } from "@/features/creator/revalidate";
import { removeAccountFiles } from "@/lib/server/storage-purge";
import { requireUser } from "@/lib/server/user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** The outbox job woken in after() (bookings) may run up to its 45 s claim budget. */
export const maxDuration = 60;

const noStore = { "Cache-Control": "no-store" };

/**
 * Deletes the signed-in account (GDPR Art. 17): the database deletion runs as the user, then the
 * cached copies of their public page and its project pages are dropped (so the next visit to an
 * address is a 404, not the old page once more) and every file of the account leaves Storage (page pictures, order photos,
 * delivered story pictures). A file that cannot be removed now waits in the deletion queue; the
 * account is gone either way.
 *
 * Bookings (ADR 0110 §12, EG19): the route sends nothing itself, however many future bookings the account has. The
 * database trigger `booking_profile_deleted` has already queued each visitor's cancellation in the outbox (with its
 * own snapshot, since the account's rows go with the deletion); the outbox job sends them, and the route only wakes it
 * in `after()` (phase B5) while bookings are on.
 */
export async function POST(request: Request) {
  const signedIn = await requireUser(request);
  if (signedIn instanceof Response) return signedIn;
  // Read before the deletion: afterwards nothing says which address the page and its projects had.
  const username = await usernameOf(signedIn.db, signedIn.user.id);
  const slugs = await projectSlugsOf(signedIn.db, signedIn.user.id);
  const { error } = await signedIn.db.rpc("delete_my_account");
  if (error) return Response.json({ ok: false, error: "serverError" }, { status: 500, headers: noStore });
  revalidateCreatorPages([username], slugs);
  if (bookingRoutesOn()) {
    after(async () => {
      await runOutboxJob(outboxEnv());
    });
  }
  try {
    await removeAccountFiles(signedIn.user.id);
  } catch {
    // Even the queue could not be written: the account is deleted; the files are left for the team to purge.
  }
  return Response.json({ ok: true }, { headers: noStore });
}
