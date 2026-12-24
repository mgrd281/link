import type { CreatorThemeConfig } from "@linkyo/tokens/creator";
import type { User } from "@supabase/supabase-js";
import * as z from "zod";

import { findPreparedAnywhere } from "@/features/previews/server/claim-anywhere";
import { movePicturesOnServer } from "@/features/previews/server/pictures";
import { fromJson, toJson } from "@/lib/supabase/json";
import type { Db } from "@/lib/supabase/server";

import { firstSite } from "../site-builders";

/** How a new page starts (an example's kind and look); sent at sign-up, kept in the user's metadata. */
export const startSchema = z.object({ kind: z.string().max(40), theme: z.record(z.string(), z.unknown()), displayName: z.string().max(60).optional() });

const UNIQUE_VIOLATION = "23505";

function unread(error: { message: string }): false {
  console.error("first site: read failed", error.message);
  return false;
}

/**
 * A new account's first page, made once, right after its first sign-in (code or emailed link):
 * the page the team prepared for this email if there is one, else a starter page in the account's
 * language (with the example it came from). Does nothing when the account already has a page.
 *
 * `false`: the account or whether a page waits for this person could not be read, its pictures could not be copied, or
 * the prepared page could not be written. The sign-in asks to try again then (H3.4): an invited person never gets an empty
 * page. `true` otherwise, also when a starter page's insert failed (logged): the dashboard makes the same one.
 */
export async function ensureFirstSite(service: Db, user: User): Promise<boolean> {
  const { data: existing, error: siteError } = await service.from("sites").select("profile_id").eq("profile_id", user.id).maybeSingle();
  if (siteError) return unread(siteError);
  if (existing) return true;
  const { data: profile, error: profileError } = await service.from("profiles").select("username, locale").eq("id", user.id).maybeSingle();
  if (profileError) return unread(profileError);
  if (!profile) return true;
  const meta: Record<string, unknown> = user.user_metadata;
  const email = user.email ?? "";
  const locale = profile.locale === "en" || profile.locale === "ar" ? profile.locale : "de";
  const invite = typeof meta.invite === "string" ? meta.invite : undefined;
  const claim = await findPreparedAnywhere({ email, username: profile.username, invite, locale });
  if (claim.kind === "unanswered") return false;
  let prepared = claim.kind === "match" ? { page: claim.page, theme: claim.theme } : undefined;
  if (prepared) {
    // Pictures of a page the team prepared lie below prepared/; the creator gets copies in their own folder.
    const own = await movePicturesOnServer({ [locale]: prepared.page }, `${user.id}/${String(new Date().getUTCFullYear())}/`, (path) => path.startsWith("prepared/"));
    const page = own?.[locale];
    if (!page) return false;
    prepared = { ...prepared, page };
  }
  const start = startSchema.safeParse(meta.start);
  const site = firstSite({
    username: profile.username,
    email,
    locale,
    prepared,
    start: claim.kind !== "match" && start.success ? { kind: start.data.kind, theme: fromJson<CreatorThemeConfig>(toJson(start.data.theme)), displayName: start.data.displayName } : undefined,
  });
  const { error } = await service.from("sites").insert({
    profile_id: user.id,
    kind: site.kind ?? null,
    onboarded: site.onboarded,
    theme: toJson(site.theme),
    page: toJson(site.page),
    legal: toJson(site.legal),
    prepared: site.prepared ? toJson(site.prepared) : null,
  });
  // Not a failure: the code and the link of one e-mail used at the same moment, and the other one was first.
  if (error && error.code !== UNIQUE_VIOLATION) {
    console.error("first site failed", error.message);
    if (prepared) return false;
  }
  // The team's verified badge carries over with a prepared page.
  if (claim.kind === "match" && claim.page.profile.verified) await service.from("profiles").update({ verified: true }).eq("id", user.id);
  return true;
}
