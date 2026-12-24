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

/** What somebody chose on the sign-up page in the browser that typed the code (`signUp` and `locale` of its request). */
export interface LatestChoices {
  locale?: "de" | "en" | "ar" | undefined;
  username?: string | undefined;
  invite?: string | undefined;
  start?: z.infer<typeof startSchema> | undefined;
  ref?: string | undefined;
}

/**
 * Gives an account that has no page yet the address chosen last, after the checks of a sign-up. False, and the address
 * stays: it is no address, reserved, waiting for its creator, gone by now, or nobody could say.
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

/**
 * A new account's first page, made once, right after its first sign-in (code or emailed link):
 * the page the team prepared for this email if there is one, else a starter page in the account's
 * language (with the example it came from). Does nothing when the account already has a page.
 *
 * The first request for a code makes the account, with what was chosen then, and Supabase Auth keeps that from then on.
 * Somebody who goes back and chooses another address, template or language, or comes with a friend's code, gets a new
 * code only. So the browser that types the code sends what it chose last (`latest`), and the code has proven the mailbox:
 * it counts here, choice by choice. An address that is gone by now leaves the first one, which the welcome flow shows. The
 * one-click link knows only the first choices.
 */
export async function ensureFirstSite(service: Db, user: User, latest?: LatestChoices): Promise<void> {
  const { data: existing } = await service.from("sites").select("profile_id").eq("profile_id", user.id).maybeSingle();
  if (existing) return;
  const { data: profile } = await service.from("profiles").select("username, locale").eq("id", user.id).maybeSingle();
  if (!profile) return;
  const meta: Record<string, unknown> = user.user_metadata;
  const email = user.email ?? "";
  const first = profile.locale === "en" || profile.locale === "ar" ? profile.locale : "de";
  const locale = latest?.locale ?? first;
  if (locale !== first) await service.from("profiles").update({ locale }).eq("id", user.id);
  let { username } = profile;
  const claim = findPrepared({ email, username, invite: typeof meta.invite === "string" ? meta.invite : undefined, locale });
  const wanted = normalizeUsername(latest?.username ?? "");
  // The form sends a random address for somebody who chose none: that is no other choice.
  const renamed = latest !== undefined && claim.kind !== "match" && wanted !== "" && wanted !== username && !isProvisionalUsername(wanted);
  if (renamed && (await takeUsername(service, { id: user.id, email }, wanted, latest, locale))) username = wanted;
  await inviteBy(service, user.id, cleanRef(latest?.ref));
  const start = startSchema.safeParse(latest?.start ?? meta.start);
  const site = firstSite({
    username,
    email,
    locale,
    prepared: claim.kind === "match" ? { page: claim.page, theme: claim.theme } : undefined,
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
  if (error) console.error("first site failed", error.message);
  // The team's verified badge carries over with a prepared page.
  if (claim.kind === "match" && claim.page.profile.verified) await service.from("profiles").update({ verified: true }).eq("id", user.id);
}
