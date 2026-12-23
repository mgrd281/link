import { randomInt } from "node:crypto";

import * as z from "zod";

import { deliver } from "@/features/admin/mail";
import { fromOwnPage } from "@/features/analytics/filter";
import { CONTACT_LIMITS, contactProblems } from "@/features/contact/form";
import { contactFormOpen } from "@/features/contact/open";
import { contactMessage } from "@/features/email/templates/contact-message";
import { COMPANY } from "@/features/legal/company";
import { loadTranslator } from "@/features/moderation/server/submit";
import { MINUTE, retryHeaders, type Verdict } from "@/lib/rate-limit";
import { requestPlace } from "@/lib/request-context";
import { readBody } from "@/lib/server/read-body";
import { sharedLimit } from "@/lib/server/shared-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * A question, maybe a second with what was forgotten: 5 per address and 3 per e-mail address an hour. And 100 messages a
 * day from everybody together: the sender's quota is shared with booking and contract e-mails, a flood must not use it up
 * (ADR 0090's table). All three count once for the whole site (lib/server/shared-limit.ts).
 */
const ADDRESS_LIMIT = sharedLimit({ name: "contact", max: 5, windowMs: 60 * MINUTE });
const EMAIL_LIMIT = sharedLimit({ name: "contact-email", max: 3, windowMs: 60 * MINUTE });
const DAY_LIMIT = sharedLimit({ name: "contact-day", max: 100, windowMs: 24 * 60 * MINUTE });

/** 4,000 characters of Arabic are 8 KB, escaped in JSON up to 24 KB. */
const MAX_BODY = 32 * 1024;

const body = z
  .object({
    name: z.string().max(CONTACT_LIMITS.name.max * 2),
    email: z.string().max(CONTACT_LIMITS.email.max * 2),
    message: z.string().max(CONTACT_LIMITS.message.max * 2),
    more: z.string().max(200),
    locale: z.enum(["de", "en", "ar"]),
  })
  .strict();

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newReference = () => Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
/** One line, no control characters, none that turns the reading direction: a name goes into the e-mail's text, never into a header. */
// eslint-disable-next-line no-control-regex -- exactly the characters to drop.
const oneLine = (text: string) => text.replace(/[\u0000-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g, " ").trim();
/** The message with its lines and tabs, without the control characters a transport could refuse the whole e-mail for. */
// eslint-disable-next-line no-control-regex -- exactly the characters to drop.
const lines = (text: string) => text.trim().replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");

const answer = (status: number, content: { ok: true } | { ok: false; error: string; fields?: string[] }, headers: Record<string, string> = {}) =>
  Response.json(content, { status, headers: { "Cache-Control": "no-store", ...headers } });
const tooMany = (verdict: Extract<Verdict, { ok: false }>) => answer(429, { ok: false, error: "tooManyRequests" }, retryHeaders(verdict));

/**
 * The contact form (/kontakt, ADR 0131): one e-mail to Linkyo (`COMPANY.email`), with the sender's address to reply to.
 * The limits keep a check value of the sender's address and e-mail address for a day at most (lib/server/shared-limit.ts);
 * nothing else is stored, nothing goes to the address that was typed, and a failure is logged without address or words
 * (`deliver`). 201 once the transport took it; 400 with the fields to correct; 403 for a request from another site or with
 * the hidden field filled in; 409 while the form is closed (`contactFormOpen`: no transport, as on production today);
 * 413 over 32 KB; 429 past a limit; 502 when the e-mail did not go out. The form names the address in the last four, so
 * nobody's words are lost without a way on.
 */
export async function POST(request: Request) {
  if (!contactFormOpen()) return answer(409, { ok: false, error: "unavailable" });
  // Before the count, as in the booking routes: another site must not use up a visitor's messages.
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
  if (!fromOwnPage(request.headers, host)) return answer(403, { ok: false, error: "refused" });
  const byAddress = await ADDRESS_LIMIT.take("address", requestPlace(request.headers).ip);
  if (!byAddress.ok) return tooMany(byAddress);
  const text = await readBody(request, MAX_BODY);
  if (text === null) return answer(413, { ok: false, error: "tooLarge" });
  let raw: unknown = null;
  try {
    raw = JSON.parse(text);
  } catch {
    raw = null;
  }
  const parsed = body.safeParse(raw);
  if (!parsed.success) return answer(400, { ok: false, error: "invalid", fields: ["message"] });
  const input = parsed.data;
  const fields = contactProblems(input);
  if (fields.length > 0) return answer(400, { ok: false, error: "invalid", fields });
  if (input.more !== "") return answer(403, { ok: false, error: "refused" });
  const email = input.email.trim();
  const byEmail = await EMAIL_LIMIT.take("email", email.toLowerCase());
  if (!byEmail.ok) return tooMany(byEmail);
  const byDay = await DAY_LIMIT.take("contact", "day");
  if (!byDay.ok) {
    // The form then names our e-mail address; whoever reads the log learns that everybody is refused.
    console.warn("contact form: the day's messages are used up");
    return tooMany(byDay);
  }
  const sent = await deliver(
    async () =>
      contactMessage(
        { to: COMPANY.email, name: oneLine(input.name).slice(0, CONTACT_LIMITS.name.max) || null, email, message: lines(input.message), language: input.locale, reference: newReference() },
        await loadTranslator("de"),
      ),
    "contact_message_failed",
  );
  return sent ? answer(201, { ok: true }) : answer(502, { ok: false, error: "server" });
}
