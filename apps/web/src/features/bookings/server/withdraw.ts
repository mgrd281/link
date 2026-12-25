import "server-only";

import { createHash } from "node:crypto";

import { isUsernameFormat } from "@linkyo/blocks/rules";
import * as z from "zod";

import { REVOKE_FIELDS, REVOKE_MAX, type RevokeField } from "@/features/bookings/manage/model";
import { loadPublicPage } from "@/features/creator/public-page";
import { CREATOR_DOMAIN } from "@/lib/page-url";
import { siteUrl } from "@/lib/site-url";
import type { Db } from "@/lib/supabase/server";

import type { VisitorCall } from "./guard";
import { bookingIpKey, emailKeys } from "./keys";
import type { Authorised } from "./manage";
import { sendInline } from "./outbox";
import { databaseRefusal, refusal, type Refusal } from "./respond";

/**
 * "Vertrag widerrufen" (§ 356a BGB) on the server: the visitor's declaration is read, keyed and handed to
 * `booking_withdraw`, which keeps it, does what it does to the booking and queues the e-mails; their first sends start
 * after the answer. Nothing here decides whether a withdrawal is valid, and nothing in the answer says whether a booking
 * was found. The typed words are never logged.
 */

export interface Declaration {
  /** One a form, so sending it twice is one declaration. */
  key: string;
  name: string;
  /** Which appointment, in the visitor's words. */
  contract: string;
  /** With whom, in the visitor's words; "" where the form was opened for a creator (`handle`). */
  creator: string;
  handle: string;
  email: string;
  locale: "de" | "en" | "ar";
}

const words = (max: number) => z.string().trim().min(1).max(max);
/** The address as booking_withdraw checks it. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const FIELDS = {
  name: words(REVOKE_MAX.name),
  contract: words(REVOKE_MAX.contract),
  creator: words(REVOKE_MAX.creator),
  email: words(REVOKE_MAX.email).regex(EMAIL),
} as const satisfies Record<RevokeField, z.ZodType<string>>;

/** The fields with a problem, every one at once, in the form's order. The creator is asked for only where the form asks. */
export const declarationErrors = (typed: Pick<Declaration, RevokeField>, asksCreator: boolean): RevokeField[] =>
  REVOKE_FIELDS.filter((field) => (field !== "creator" || asksCreator) && !FIELDS[field].safeParse(typed[field]).success);

const receipt = z.object({
  receivedAt: z.string(),
  name: z.string(),
  contract: z.string(),
  creator: z.string().nullable(),
  email: z.string(),
  mailed: z.boolean(),
  state: z.enum(["cancelled", "stays"]).nullable(),
  named: z.boolean(),
  contact: z.object({ name: z.string().nullish(), email: z.string().nullish(), phone: z.string().nullish() }).nullable(),
});

/** What the visitor is told of a declaration: as it was received, never whether it matched a booking. */
export type Received = z.infer<typeof receipt> & { ok: true };

/** The database gave up a lock or found an account gone in the same moment: nothing was written, so the same is asked again. */
const AGAIN = new Set(["55P03", "40P01"]);
const TRIES = 3;

/** `link`: the booking of the visitor's personal link (or of its number and code), already checked. */
export async function withdraw(call: VisitorCall, declared: Declaration, link: Authorised | null): Promise<Received | Refusal> {
  const [name, contract, creator, email] = [declared.name.trim(), declared.contract.trim(), declared.creator.trim(), declared.email.trim().toLowerCase()];
  // The key of the global limit alone, which is the same for every account.
  const emailKey = emailKeys(call.secrets, "", email)?.global;
  if (emailKey === undefined) return refusal(400, "invalid", { field: "email" });
  const input = {
    key: declared.key,
    // What was declared and by whom: the same form sent twice is one declaration, a corrected one a new one.
    hash: createHash("sha256").update(JSON.stringify([name, contract, creator, declared.handle, email, link?.id ?? null])).digest("hex"),
    name,
    contract,
    creator,
    // A page of ours may also be typed with a host only this server knows (a preview, the site's own domain).
    creator_handle: creator === "" ? "" : handleIn(creator),
    handle: declared.handle,
    email,
    locale: declared.locale,
    manage_id: link?.id ?? null,
    manage_version: link?.version ?? null,
    ip_key: bookingIpKey(call.place.ip, call.now),
    email_key: emailKey,
  };
  for (let attempt = 1; ; attempt += 1) {
    const { data, error } = await call.client.rpc("booking_withdraw", { input });
    if (error) {
      if (AGAIN.has(error.code) && attempt < TRIES) continue;
      return databaseRefusal(error, call.now);
    }
    if (typeof data === "object" && data !== null && "limit" in data) return refusal(429, "limit");
    const received = receipt.safeParse(data);
    if (!received.success) return refusal(502, "failed");
    sendInline(data);
    return { ok: true, ...received.data };
  }
}

/** A creator as the form names them, and whom to write to when it cannot be sent. */
export interface NamedCreator {
  username: string;
  name: string;
  legal: { name: string; address: string; email: string | null; phone: string | null } | null;
}

/**
 * The one creator a page address means, or null: no public page has it, or it may mean more than one (a name is free again
 * once its owner changed it, and paid bookings were made under it before; booking_creators_named). The form then asks.
 */
export async function creatorNamed(client: Db, handle: string): Promise<NamedCreator | null> {
  if (!isUsernameFormat(handle)) return null;
  const found = await loadPublicPage(handle);
  if (!found) return null;
  const { data: account } = await client.from("profiles").select("id").eq("username", handle).maybeSingle();
  if (!account) return null;
  const others = await client.from("booking_agreements").select("id").eq("username", handle).or(`profile_id.is.null,profile_id.neq.${account.id}`).limit(1);
  if (others.error || others.data.length > 0) return null;
  return { username: handle, name: found.page.profile.displayName, legal: found.legal };
}

/**
 * The page name in what somebody typed as the creator: as booking_handle_in reads it, and in an address on any host that
 * serves creator pages (their domain, the site's own); "" for anything else.
 */
export function handleIn(typed: string): string {
  const address = typed.trim().toLowerCase().replace(/^(https?:\/\/)?(www\.)?/, "");
  const host = ["linkyo.app", CREATOR_DOMAIN, siteUrl().host.replace(/^www\./, "")].find((own) => address.startsWith(`${own}/`));
  const path = host === undefined ? address : address.slice(host.length + 1).replace(/^(de|en|ar|u|b)\//, "");
  const name = path.replace(/^@/, "").replace(/[/?#].*$/, "");
  return isUsernameFormat(name) ? name : "";
}
