import type { Page } from "@linkyo/blocks";
import type { CreatorThemeConfig } from "@linkyo/tokens/creator";
import type { User } from "@supabase/supabase-js";
import * as z from "zod";

import { findPreparedAnywhere } from "@/features/previews/server/claim-anywhere";
import { movePicturesOnServer } from "@/features/previews/server/pictures";
import { fromJson, toJson } from "@/lib/supabase/json";
import type { Db } from "@/lib/supabase/server";

import { firstSite } from "../site-builders";
import { isProvisionalUsername, localUsernameStatus, normalizeUsername } from "../username";

import { cleanRef, inviteBy } from "./referrals";

/** How a new page starts (an example's kind and look); sent at sign-up, kept in the user's metadata. */
export const startSchema = z.object({ kind: z.string().max(40), theme: z.record(z.string(), z.unknown()), displayName: z.string().max(60).optional() });

const UNIQUE_VIOLATION = "23505";

/**
 * What somebody chose on the sign-up page in the browser that typed the code (`signUp` and `locale` of its request). A
 * request with an address (`username`) has said everything there was to choose: no `start` is no template. Without one it
 * is the link in the e-mail or an older page still open, which know the friend's code (`ref`) alone.
 */
export interface LatestChoices {
  locale?: Language | undefined;
  username?: string | undefined;
  invite?: string | undefined;
  start?: z.infer<typeof startSchema> | undefined;
  ref?: string | undefined;
}

/**
 * Gives an account whose first page was just made another address, after the checks of a sign-up. False, and the first one
 * stays: it is no address, reserved, waiting for its creator (`waits`), gone by now, or nobody could say.
 */
async function takeUsername(service: Db, id: string, wanted: string, waits: () => Promise<boolean>): Promise<boolean> {
  if (localUsernameStatus(wanted) !== "ok") return false;
  if (await waits()) return false;
  const { data: status, error: unknown } = await service.rpc("username_status", { candidate: wanted });
  if (unknown) console.error("latest address not checked", unknown.code);
  if (status !== "ok") return false;
  const { error } = await service.from("profiles").update({ username: wanted }).eq("id", id);
  // Somebody took it since the check.
  if (error && error.code !== UNIQUE_VIOLATION) console.error("latest address not taken", error.code);
  return !error;
}

type Language = "de" | "en" | "ar";
type Prepared = NonNullable<Parameters<typeof firstSite>[0]["prepared"]>;
/** The prepared page, and the address the team keeps for its owner. */
type Waiting = Partial<Record<Language, Prepared & { username: string }>>;

/**
 * The page the team prepared for this person, in each of `languages`: empty for everybody else. Pictures of a page kept in
 * the database lie below prepared/, and the creator gets copies in `folder`, their own; asked for all languages at once, each
 * is copied once. Null: nobody could say, or a picture could not be copied.
 */
async function preparedFor(person: { email: string; invite: string | undefined; username: string }, languages: readonly Language[], folder: string): Promise<Waiting | null> {
  const asked = [...new Set(languages)];
  const claims = await Promise.all(asked.map(async (locale) => [locale, await findPreparedAnywhere({ ...person, locale })] as const));
  if (claims.some(([, claim]) => claim.kind === "unanswered")) return null;
  const waiting: Waiting = {};
  for (const [locale, claim] of claims) if (claim.kind === "match") waiting[locale] = { page: claim.page, theme: claim.theme, username: claim.username };
  const pages = Object.fromEntries(Object.entries(waiting).map(([locale, { page }]) => [locale, page]));
  if (Object.keys(pages).length === 0) return waiting;
  const own: Partial<Record<string, Page>> | null = await movePicturesOnServer(pages, folder, (path) => path.startsWith("prepared/"));
  if (!own) return null;
  for (const [locale, prepared] of Object.entries(waiting)) {
    const page = own[locale];
    if (page) prepared.page = page;
  }
  return waiting;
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
 * from what the account has, and only the request that made it goes on to change the account and that page. Another
 * request that was faster (the code and the link of one e-mail at once) changes nothing.
 *
 * An invited person gets the address the team prepared, whatever they had typed: also with an account from before the page
 * was prepared, whose first sign-in this is. When somebody else has it, the one they chose last counts.
 *
 * `false`: the account or whether a page waits for this person could not be read, its pictures could not be copied, or
 * the prepared page could not be written. There is no page then, and the sign-in asks to try again (H3.4): an invited
 * person never gets an empty one. Copied pictures and the badge may be there already; the next code goes on from them.
 * `true` otherwise, also when a starter page's insert failed (logged): the dashboard makes the same one.
 */
export async function ensureFirstSite(service: Db, user: User, latest?: LatestChoices): Promise<boolean> {
  const { data: existing, error: unread } = await service.from("sites").select("profile_id").eq("profile_id", user.id).maybeSingle();
  if (unread) console.error("first site not looked for", unread.code);
  if (unread) return false;
  if (existing) return true;
  const { data: profile, error: unknown } = await service.from("profiles").select("username, locale").eq("id", user.id).maybeSingle();
  if (unknown) console.error("first site without its account", unknown.code);
  if (unknown) return false;
  if (!profile) return true;
  const meta: Record<string, unknown> = user.user_metadata;
  const email = user.email ?? "";
  const invite = typeof meta.invite === "string" ? meta.invite : undefined;
  const account: { username: string; locale: Language } = { username: profile.username, locale: profile.locale === "en" || profile.locale === "ar" ? profile.locale : "de" };
  const waiting = await preparedFor({ email, invite, username: account.username }, [account.locale, latest?.locale ?? account.locale], `${user.id}/${String(new Date().getUTCFullYear())}/`);
  if (!waiting) return false;
  const invited = waiting[account.locale];
  const start = startSchema.safeParse(latest?.username === undefined ? meta.start : latest.start);
  const siteNow = () =>
    firstSite({
      ...account,
      email,
      prepared: waiting[account.locale],
      start: !invited && start.success ? { kind: start.data.kind, theme: fromJson<CreatorThemeConfig>(toJson(start.data.theme)), displayName: start.data.displayName } : undefined,
    });

  // The team's verified badge carries over with a prepared page (the database writes it into the page from here).
  if (invited?.page.profile.verified) {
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
    // The account has its page since the look above.
    if (error.code === UNIQUE_VIOLATION) return true;
    console.error("first site failed", error.code);
    return !invited;
  }

  const { username, locale } = account;
  if (latest?.locale && latest.locale !== locale && (await takeLocale(service, user.id, latest.locale))) account.locale = latest.locale;
  for (const wanted of [invited?.username, latest?.username].map((name) => normalizeUsername(name ?? ""))) {
    // The address they have is the best one left. (The form sends a random one for somebody who chose none: no other choice.)
    if (wanted === username) break;
    if (wanted === "" || isProvisionalUsername(wanted)) continue;
    // Their own page's address waits for nobody else. Any other does when somebody's page is prepared there, or nobody could
    // say; an invited person's e-mail address would answer with their own page.
    const asked = invited ? { email: "" } : { email, invite: latest?.invite };
    const waits = async () => wanted !== invited?.username && (await findPreparedAnywhere({ ...asked, username: wanted, locale: account.locale })).kind !== "none";
    if (await takeUsername(service, user.id, wanted, waits)) {
      account.username = wanted;
      break;
    }
  }
  if (account.username !== username || account.locale !== locale) {
    const { error: behind } = await service.from("sites").update({ page: toJson(siteNow().page) }).eq("profile_id", user.id);
    if (behind) console.error("first site left as it was", behind.code);
  }
  await inviteBy(service, user.id, cleanRef(latest?.ref));
  return true;
}
