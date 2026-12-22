import { mfaRefusal } from "@/features/admin/mfa/answers";
import { systemSite } from "@/features/admin/system/server";
import { requireUser } from "@/lib/server/user";
import { missingInDatabase } from "@/lib/supabase/missing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };
const refuse = (status: 403 | 502, error: string) => Response.json({ ok: false, error }, { status, headers: noStore });
const answer = (database: unknown) => Response.json({ ok: true, database, site: systemSite() }, { headers: noStore });

/**
 * The owner's System card (programme H3.3): what the database says about the background work (`admin_system_state()`,
 * asked as the signed-in member, so the database decides who is an owner) and what only this server knows, as yes, no
 * or a word (`systemSite`): never a variable's value. 401 without a session (503 while the sign-in service is out),
 * 403 for everybody but an owner (`mfaRequired` for an owner without the second step), 502 when the database refuses
 * for another reason. While the function is missing (the code runs ahead of the owner's migration), an owner gets
 * `database: "missing"` and the server's part.
 */
export async function GET(request: Request): Promise<Response> {
  const signedIn = await requireUser(request, { outage: "unavailable" });
  if (signedIn instanceof Response) return signedIn;
  const { data, error } = await signedIn.db.rpc("admin_system_state");
  if (error === null) return typeof data === "object" && data !== null && !Array.isArray(data) ? answer(data) : refuse(502, "database");
  const second = mfaRefusal(error);
  if (second) return refuse(403, second);
  if (error.code === "42501") return refuse(403, "forbidden");
  if (!missingInDatabase(error)) return refuse(502, "database");
  // `team.manage` is the owner's alone; has_permission() is on every database that has a team.
  const owner = await signedIn.db.rpc("has_permission", { wanted: "team.manage" });
  if (owner.error !== null) return refuse(502, "database");
  return owner.data ? answer("missing") : refuse(403, "forbidden");
}
