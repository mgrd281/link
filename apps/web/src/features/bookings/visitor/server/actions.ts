"use server";

import { randomUUID } from "node:crypto";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { EMAIL } from "@/features/bookings/email-rule";
import { createBooking } from "@/features/bookings/server/create";
import { actionPost, bookingRoutesOn } from "@/features/bookings/server/guard";
import { isTimeRefusal, type Refusal } from "@/features/bookings/server/respond";
import { bookingSecrets, formStartHuman } from "@/features/bookings/server/tokens";
import { bookingStatus, correctEmail, holdCode, resendLink, type CodeAction } from "@/features/bookings/server/visitor-calls";
import { loadPublicPage } from "@/features/creator/public-page";
import { dayIn } from "@/lib/time/zoned";

import { flowHref, readFlowOffer, type FlowLang, type FlowOffer } from "../flow";
import { NO_FIELDS, type DetailsNotice, type FieldName, type Fields, type FlowOutcome, type ShownState } from "../outcome";

/**
 * The flow's forms without JavaScript (ADR 0110 §8, plan B4 item 1a): one server action for step 3, the code screen and
 * the success view, bound to the creator's name and the address's language, used through `useActionState`. It runs
 * B3's checks (`actionPost`) and B3's work (`createBooking`, `holdCode`, `correctEmail`, `bookingStatus`) and returns
 * what the page shows; Next.js renders the page with it in the answer of the POST itself (200, `no-store`), so the
 * manage token stays in the state and in hidden fields and never enters an address, the history or a request log. A
 * reload re-POSTs the same idempotency key and finds the same booking (no second e-mail). A time that is gone, a
 * service that changed and an offer that ended lead (303) to the address that shows them: step 2 with the stale time
 * (the page checks it again, read-only, and offers the three nearest), step 1, the flow's root.
 */

const value = (form: FormData, name: string): string => {
  const entry = form.get(name);
  return typeof entry === "string" ? entry : "";
};

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LANGS: readonly FlowLang[] = ["de", "en", "ar"];

const fieldsOf = (form: FormData): Fields => ({
  name: value(form, "name").slice(0, 400),
  email: value(form, "email").slice(0, 400),
  phone: value(form, "phone").slice(0, 200),
  address: value(form, "address").slice(0, 800),
  note: value(form, "note").slice(0, 2000),
});

const stateOf = (form: FormData): ShownState => ({
  reference: value(form, "reference"),
  status: value(form, "status"),
  startsAt: value(form, "startsAt"),
  endsAt: value(form, "endsAt"),
  expiresAt: value(form, "expiresAt") || null,
});

/**
 * The fields' own problems, every one at once, in the form's order (the database checks them again). The box for the early
 * start only counts as missing on the offer the page showed: on another one it may not have been there.
 */
function fieldErrors(offer: FlowOffer, optionId: string, fields: Fields, { agreed, early }: { agreed: string; early: boolean }): FieldName[] {
  const option = offer.services.flatMap((service) => service.options).find((item) => item.id === optionId);
  const place = offer.places.find((item) => item.id === option?.placeId);
  const errors: FieldName[] = [];
  if (fields.name.trim() === "") errors.push("name");
  if (!EMAIL.test(fields.email.trim())) errors.push("email");
  if (offer.fields.phone === "required" && fields.phone.trim() === "") errors.push("phone");
  if (place?.kind === "visit" && fields.address.trim() === "") errors.push("address");
  if (fields.note.length > 500) errors.push("note");
  if (option?.priceMode === "fixed" && option.withdrawal === "standard" && option.agreed === agreed && !early) errors.push("early");
  return errors;
}

/** Where a refusal leads: step 2 with the stale time, step 1, the root. */
function addresses(username: string, lang: FlowLang | null, offer: FlowOffer | null, optionId: string, startsAt: string) {
  const service = offer?.services.find((item) => item.options.some((option) => option.id === optionId));
  const option = service?.options.find((item) => item.id === optionId);
  const root = flowHref(username, lang, {});
  const start = Number.isNaN(Date.parse(startsAt)) ? null : new Date(startsAt);
  return {
    root,
    service: service && offer && offer.services.length > 1 ? flowHref(username, lang, { view: "services", service: service.id }) : root,
    time:
      offer && service && option && start
        ? flowHref(username, lang, { service: service.id, place: option.placeId, minutes: option.minutes, day: dayIn(offer.timeZone, start), start: start.toISOString() })
        : root,
  };
}

const details = (fields: Fields, key: string, errors: FieldName[] = [], notice: DetailsNotice | null = null): FlowOutcome => ({ kind: "details", fields, key, errors, notice });

const FIELD_NAMES: readonly FieldName[] = ["name", "email", "phone", "address", "note", "early"];

/** A refusal of step 3 as the page shows it (ADR 0110 §5's map). */
function refused(outcome: Refusal, fields: Fields, key: string, to: ReturnType<typeof addresses>): FlowOutcome {
  if (isTimeRefusal(outcome.error)) redirect(to.time);
  if (outcome.error === "service" || outcome.error === "option") redirect(to.service);
  if (outcome.error === "unavailable" || outcome.error === "notFound") redirect(to.root);
  if (outcome.error === "invalid") {
    const field = FIELD_NAMES.find((name) => name === outcome.extra?.field);
    return field ? details(fields, key, [field]) : details(fields, key, [], "failed");
  }
  // The page draws the offer as it is now, everything typed kept and the box empty.
  if (outcome.error === "changed") return details(fields, key, [], "changed");
  // A used key with other fields, or a lock that ran out: the same fields with a fresh key (§5).
  if (outcome.error === "key_reuse" || outcome.error === "busy_retry") return details(fields, randomUUID(), [], "again");
  if (outcome.error === "limit") {
    const reason = outcome.extra?.reason;
    return details(fields, key, [], reason === "ip_holds" ? "holdsOpen" : reason === "account_holds" ? "manyHolds" : reason === "email" ? "emailLimit" : "failed");
  }
  return details(fields, key, [], "failed");
}

async function submitDetails(username: string, lang: FlowLang | null, form: FormData): Promise<FlowOutcome> {
  const fields = fieldsOf(form);
  const key = GUID.test(value(form, "idempotencyKey")) ? value(form, "idempotencyKey").toLowerCase() : randomUUID();
  // The language switch on step 3: the same step in the other language, every field kept (no booking).
  if (value(form, "intent").startsWith("lang:")) return details(fields, key);
  // The island was told the offer changed: the same step drawn anew, in the same way.
  if (value(form, "intent") === "changed") return details(fields, key, [], "changed");
  const offer = readFlowOffer((await loadPublicPage(username))?.booking?.offer);
  const optionId = value(form, "optionId");
  const startsAt = value(form, "startsAt");
  const to = addresses(username, lang, offer, optionId, startsAt);
  if (!offer) redirect(to.root);
  const agreed = value(form, "agreed");
  const early = value(form, "early") === "1";
  const errors = fieldErrors(offer, optionId, fields, { agreed, early });
  if (errors.length > 0) return details(fields, key, errors);
  const call = await actionPost(await headers(), "create", form);
  if ("ok" in call) return refused(call, fields, key, to);
  const optional = (name: keyof Fields) => (fields[name].trim() === "" ? {} : { [name]: fields[name] });
  const timeZone = value(form, "timeZone");
  const body = {
    optionId,
    ...(GUID.test(value(form, "serviceId")) ? { serviceId: value(form, "serviceId") } : {}),
    startsAt,
    name: fields.name,
    email: fields.email,
    ...optional("phone"),
    ...optional("address"),
    ...optional("note"),
    ...(lang ? { locale: lang } : {}),
    ...(timeZone ? { timeZone } : {}),
    ...(agreed ? { agreed } : {}),
    ...(early ? { early } : {}),
    idempotencyKey: key,
    ...(value(form, "formStart") ? { formStart: value(form, "formStart") } : {}),
    ...(value(form, "homepage") ? { homepage: value(form, "homepage") } : {}),
  };
  const created = await createBooking({ client: call.client, secrets: call.secrets, username, body, ip: call.place.ip, now: call.now });
  if (!created.ok) return refused(created, fields, key, to);
  if (created.booking.status === "pending_code") {
    return { kind: "code", token: created.manageToken, key, receipt: created.receipt, fields, booking: created.booking, notice: null, triesLeft: null, extended: false };
  }
  const state = await bookingStatus(call.client, username, key, call.now);
  return {
    kind: "success",
    token: created.manageToken,
    key,
    receipt: created.receipt,
    email: fields.email.trim(),
    booking: created.booking,
    mail: "ok" in state ? null : state.mail,
    corrected: false,
    correctError: false,
  };
}

/** Step 3 drawn again goes on with the start of the form that was sent, once that counts as a person's (§10). */
function goingOn(outcome: FlowOutcome, username: string, started: string): FlowOutcome {
  const secrets = bookingSecrets();
  return outcome.kind === "details" && secrets && formStartHuman(secrets, started, username) ? { ...outcome, started } : outcome;
}

const CODE_ACTIONS: readonly CodeAction[] = ["confirm", "resend", "extend", "release"];

/** The code screen: confirm, a new code, more time, or another address (step 3 again, the hold released). */
async function codeScreen(username: string, lang: FlowLang | null, form: FormData): Promise<FlowOutcome> {
  const fields = fieldsOf(form);
  const token = value(form, "token");
  const key = value(form, "idempotencyKey");
  const booking = stateOf(form);
  const action = CODE_ACTIONS.find((item) => item === value(form, "action")) ?? "confirm";
  const extended = value(form, "extended") === "1";
  const receipt = value(form, "receipt");
  const screen = (patch: Partial<Extract<FlowOutcome, { kind: "code" }>> = {}): FlowOutcome => ({ kind: "code", token, key, receipt, fields, booking, notice: null, triesLeft: null, extended, ...patch });
  const call = await actionPost(await headers(), "code", form);
  if ("ok" in call) return screen();
  const answer = await holdCode(call, token, action, action === "confirm" ? value(form, "code") : undefined);
  if ("ok" in answer) {
    if (answer.error === "limit") return screen(answer.extra?.reason === "code_sends" ? { notice: "noMore" } : { extended: true });
    // The hold is gone (or its token no longer fits): the flow from its start.
    if (answer.error === "notFound") redirect(flowHref(username, lang, {}));
    return screen();
  }
  if (action === "release") return details(fields, randomUUID());
  // The time came too close while the code was open (a manual hold needs the notice): the time again.
  if (answer.answer === "notice") {
    const offer = readFlowOffer((await loadPublicPage(username))?.booking?.offer);
    redirect(addresses(username, lang, offer, value(form, "optionId"), booking.startsAt).time);
  }
  if (answer.booking.status === "confirmed" || answer.booking.status === "requested") {
    const state = await bookingStatus(call.client, username, key, call.now);
    return { kind: "success", token, key, receipt, email: fields.email.trim(), booking: answer.booking, mail: "ok" in state ? null : state.mail, corrected: false, correctError: false };
  }
  if (answer.booking.status !== "pending_code") return screen({ booking: answer.booking, notice: "expired" });
  if (action === "confirm") return screen({ booking: answer.booking, notice: "wrong", triesLeft: answer.triesLeft ?? null });
  if (action === "resend") return screen({ booking: answer.booking, notice: "resent" });
  return screen({ booking: answer.booking, notice: "extended", extended: true });
}

/** The success view: "Aktualisieren" reads the state again, "Korrigieren" replaces the address (once, 15 minutes). */
async function successView(username: string, form: FormData): Promise<FlowOutcome> {
  const token = value(form, "token");
  const key = value(form, "idempotencyKey");
  const base = { kind: "success" as const, token, key, receipt: value(form, "receipt"), email: value(form, "email").trim(), booking: stateOf(form), corrected: false, correctError: false };
  if (value(form, "intent") === "correct") {
    const call = await actionPost(await headers(), "email", form);
    const corrected = "ok" in call ? call : await correctEmail(call, token, value(form, "newEmail"));
    if ("ok" in corrected) return { ...base, mail: null, correctError: true };
    return { ...base, token: corrected.manageToken, email: value(form, "newEmail").trim(), booking: corrected.booking, mail: null, corrected: true };
  }
  const call = await actionPost(await headers(), "status", form);
  const state = "ok" in call ? call : await bookingStatus(call.client, username, key, call.now);
  return { ...base, booking: "ok" in state ? base.booking : { ...base.booking, status: state.status }, mail: "ok" in state ? null : state.mail };
}

/**
 * The one action of step 3 and the screens after it (`useActionState`): the hidden `form` field names the form. The
 * bound name and language come from the page; a language that is none of ours counts as the page's own.
 */
export async function flowAction(username: string, lang: string | null, _previous: FlowOutcome | null, form: FormData): Promise<FlowOutcome | null> {
  // Bookings off (or no accounts): no form of the flow answers, whatever was posted, and nothing is read; the page
  // itself is the 404 then.
  if (!bookingRoutesOn()) return null;
  const language = LANGS.find((item) => item === lang) ?? null;
  switch (value(form, "form")) {
    case "details":
      return goingOn(await submitDetails(username, language, form), username, value(form, "formStart"));
    case "code":
      return codeScreen(username, language, form);
    case "success":
      return successView(username, form);
    default:
      return details(NO_FIELDS, randomUUID());
  }
}

/** "Schon gebucht? Link erneut senden": the same answer for known and unknown addresses (`useActionState`). */
export async function linkAgain(username: string, _sent: boolean, form: FormData): Promise<boolean> {
  const call = await actionPost(await headers(), "link", form);
  if ("ok" in call) return true;
  await resendLink(call, username, value(form, "email").trim());
  return true;
}
