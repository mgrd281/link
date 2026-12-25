import * as z from "zod";

import { mfaRefusal } from "@/features/admin/mfa/answers";
import { revalidateCreatorPages } from "@/features/creator/revalidate";
import { releaseDomain, verifiedDomainOf } from "@/features/custom-domains/server/release";
import { removeAccountFiles } from "@/lib/server/storage-purge";
import { requireUser } from "@/lib/server/user";
import { serviceSupabase } from "@/lib/supabase/server";

import { customerAddress } from "../../username";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

/**
 * The team deletes a customer: `admin_delete_customer` runs as the team member (the database checks
 * the `customers.delete` permission and writes the activity log), then the cached copies of the
 * customer's public page and project pages are dropped, their own domain leaves the Vercel project (ADR 0125) and
 * their files leave Storage; whatever cannot be removed now waits in the deletion queue.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const customer = z.uuid().safeParse(id);
  if (!customer.success) return Response.json({ ok: false, error: "invalid" }, { status: 400, headers: noStore });
  const signedIn = await requireUser(request);
  if (signedIn instanceof Response) return signedIn;
  // Read before the deletion: afterwards nothing says which addresses the page had. They are used
  // only once the database has let this caller delete the customer.
  const { username, slugs } = await customerAddress(customer.data);
  const domain = await verifiedDomainOf(() => serviceSupabase(), customer.data);
  const { error } = await signedIn.db.rpc("admin_delete_customer", { customer: customer.data });
  if (error) {
    const forbidden = error.code === "42501";
    return Response.json({ ok: false, error: mfaRefusal(error) ?? (forbidden ? "forbidden" : "serverError") }, { status: forbidden ? 403 : 500, headers: noStore });
  }
  revalidateCreatorPages([username], slugs);
  // The customer's own domain (ADR 0125) leaves the Vercel project too; the row went with the account.
  await releaseDomain(domain);
  try {
    await removeAccountFiles(customer.data);
  } catch {
    // Even the queue could not be written: the account is deleted; the files are left for a later purge.
  }
  return Response.json({ ok: true }, { headers: noStore });
}
