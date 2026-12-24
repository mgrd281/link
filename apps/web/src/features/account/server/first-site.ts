import type { CreatorThemeConfig } from "@linkyo/tokens/creator";
import type { User } from "@supabase/supabase-js";
import * as z from "zod";

import { findPrepared } from "@/features/previews/claim";
import { fromJson, toJson } from "@/lib/supabase/json";
import type { Db } from "@/lib/supabase/server";

import { firstSite } from "../site-builders";
import { isProvisionalUsername, localUsernameStatus, normalizeUsername } from "../username";

import { cleanRef, inviteBy } from "./referrals";

/** How a new page starts (an example's kind and look); sent at sign-up, kept in the user's metadata. */
export const startSchema = z.object({ kind: z.string().max(40), theme: z.record(z.string(), z.unknown()), displayName: z.string().max(60).optional() });

/**
 * What somebody chose on the sign-up page in the browser that typed the code (`signUp` and `locale` of its request). A
 * request with an address (`username`) has said everything there was to choose: no `start` is no template. Without one it
 * is the link in the e-mail or an older page still open, which know the friend's code (`ref`) alone.
 */
export interface LatestChoices {
  locale?: "de" | "en" | "ar" | undefined;
  username?: string | undefined;
  invite?: string | undefined;
  start?: z.infer<typeof startSchema> | undefined;
  ref?: string | undefined;
}

/**
 * Gives an account whose first page was just made the address chosen last, after the checks of a sign-up. False, and the
 * first one stays: it is no address, reserved, waiting for its creator, gone by now, or nobody could say.
 */
async function takeUsername(service: Db, user: { id: string; email: string }, wanted: string, latest: LatestChoices, locale: string): Promise<boolean> {
  if (localUsernameStatus(wanted) !== "ok") return false;
  if (findPrepared({ email: user.email, username: wanted, invite: latest.invite, locale }).kind !== "none") return false;
  const { data: status, error: unknown } = await service.rpc("username_status", { candidate: wanted });
  if (unknown) console.error("latest address not checked", unknown.code);
  if (status !== "ok") return false;
  const { error } = await service.from("profiles").update({ username: wanted }).eq("id", user.id);
  // 23505: somebody took it since the check.
  if (error && error.code !== "23505") console.error("latest address not taken", error.code);
  return !error;
}

/** Gives an account the language chosen last. False, and the first one stays: the database did not answer. */
async function takeLocale(service: Db, id: string, locale: string): Promise<boolean> {
  const { error } = await service.from("profiles").update({ locale }).eq("id", id);
  if (error) console.error("latest language not kept", error.code);
  return !error;
}

/**
 * A new account's first page, made once, right after its first sign-in (code or emailed link):
 * the page the team prepared for this email if there is one, else a starter page in the account's
 * language (with the example it came from). Does nothing when the account already has a page.
 *
 * The first request for a code makes the account, with what was chosen then, and Supabase Auth keeps that from then on.
 * Somebody who goes back and chooses another address, template or language, or comes with a friend's code, gets a new
 * code only. So the browser that types the code sends what it chose last (`latest`), and the code has proven the mailbox:
 * it counts here. An address that is gone by now leaves the first one, which the welcome flow shows. The one-click link
 * proves the mailbox too, but of the choices it carries only the friend's code; the rest is as at the first request.
 *
 * All of it is for an account without a page alone, and the table takes one page an account: so the page is made first,
 * from what the account has, and only the request that made it goes on to change the account and that page. A read that
 * failed, or another request that was faster (the code and the link of one e-mail at once), changes nothing.
 */
export async function ensureFirstSite(service: Db, user: User, latest?: LatestChoices): Promise<void> {
  const { data: existing, error: unread } = await service.from("sites").select("profile_id").eq("profile_id", user.id).maybeSingle();
  if (unread) console.error("first site not looked for", unread.code);
  if (unread || existing) return;
  const { data: profile, error: unknown } = await service.from("profiles").select("username, locale").eq("id", user.id).maybeSingle();
  if (unknown) console.error("first site without its account", unknown.code);
  if (!profile) return;
  const meta: Record<string, unknown> = user.user_metadata;
  const email = user.email ?? "";
  const invite = typeof meta.invite === "string" ? meta.invite : undefined;
  const start = startSchema.safeParse(latest?.username === undefined ? meta.start : latest.start);
  const account: { username: string; locale: "de" | "en" | "ar" } = { username: profile.username, locale: profile.locale === "en" || profile.locale === "ar" ? profile.locale : "de" };
  const prepared = () => findPrepared({ email, invite, ...account });
  const siteNow = () => {
    const claim = prepared();
    return firstSite({
      ...account,
      email,
      prepared: claim.kind === "match" ? { page: claim.page, theme: claim.theme } : undefined,
      start: claim.kind !== "match" && start.success ? { kind: start.data.kind, theme: fromJson<CreatorThemeConfig>(toJson(start.data.theme)), displayName: start.data.displayName } : undefined,
    });
  };

  const claim = prepared();
  // The team's verified badge carries over with a prepared page (the database writes it into the page from here).
  if (claim.kind === "match" && claim.page.profile.verified) {
    const { error: unmarked } = await service.from("profiles").update({ verified: true }).eq("id", user.id);
    if (unmarked) console.error("badge not carried over", unmarked.code);
  }
  const site = siteNow();
  const { error } = await service.from("sites").insert({
    profile_id: user.id,
    kind: site.kind ?? null,
    onboarded: site.onboarded,
    theme: toJson(site.theme),
    page: toJson(site.page),
    legal: toJson(site.legal),
    prepared: site.prepared ? toJson(site.prepared) : null,
  });
  if (error) {
    // 23505: the account has its page since the look above.
    if (error.code !== "23505") console.error("first site failed", error.code);
    return;
  }

  const { username, locale } = account;
  if (latest?.locale && latest.locale !== locale && (await takeLocale(service, user.id, latest.locale))) account.locale = latest.locale;
  const wanted = normalizeUsername(latest?.username ?? "");
  // The form sends a random address for somebody who chose none: that is no other choice.
  const renamed = latest !== undefined && claim.kind !== "match" && wanted !== "" && wanted !== username && !isProvisionalUsername(wanted);
  if (renamed && (await takeUsername(service, { id: user.id, email }, wanted, latest, account.locale))) account.username = wanted;
  if (account.username !== username || account.locale !== locale) {
    const { error: behind } = await service.from("sites").update({ page: toJson(siteNow().page) }).eq("profile_id", user.id);
    if (behind) console.error("first site left as it was", behind.code);
  }
  await inviteBy(service, user.id, cleanRef(latest?.ref));
}
