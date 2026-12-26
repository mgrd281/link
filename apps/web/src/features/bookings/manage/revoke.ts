import "server-only";

import { randomUUID } from "node:crypto";

import { getTranslations } from "next-intl/server";

import { bookingLocale, formatLongDay, formatTime, listComma } from "@/features/bookings/format";
import { mayNameReference } from "@/features/bookings/reference";
import { actionPost, type VisitorCall } from "@/features/bookings/server/guard";
import { authorise, isRefusal } from "@/features/bookings/server/manage";
import { isManageRefusal, runManage } from "@/features/bookings/server/manage-run";
import type { ManageRow } from "@/features/bookings/server/view";
import { creatorNamed, declarationErrors, handleIn, withdraw, type Declaration, type NamedCreator, type Received } from "@/features/bookings/server/withdraw";
import type { FlowLang } from "@/features/bookings/visitor/flow";
import { oneLine } from "@/features/legal/visitor-withdrawal";
import { paymentsEnabled } from "@/lib/flags";
import { serviceSupabase } from "@/lib/supabase/server";
import { dayIn } from "@/lib/time/zoned";

import { readAuth, REVOKE_FIELDS, type ManageAuth, type ManageScreen, type RevokeField } from "./model";

/**
 * "Vertrag widerrufen" at `/<lang>/termin?widerruf=<username>` (§ 356a BGB): one form with the visitor's name, which
 * appointment, and where the receipt goes, and one button; no login, no code, no reason, no "are you sure". It works
 * without JavaScript, for a blocked address and whatever became of the page or the booking, and it answers the same
 * whether a booking was found or not. From a personal link it comes filled in; a link that opens nothing gives the empty
 * form, never an error.
 *
 * The brake per address and instance is for forms that cannot fit a booking surely. One that comes with a personal link
 * or a booking number is neither counted nor held back here: wrong links and codes have their own limits (server/manage.ts),
 * and `booking_withdraw` counts what fits no booking.
 */

const ZONE = "Europe/Berlin";
const isolate = (text: string) => `\u2068${text}\u2069`;

type Typed = Pick<Declaration, RevokeField>;
const NOTHING: Typed = { name: "", contract: "", creator: "", email: "" };

interface FormState {
  lang: FlowLang;
  /** The page address the form was opened for, as it came (its format checked), "" without one. */
  handle: string;
  /** Whom the form is for, when the page knows. */
  target: NamedCreator | null;
  auth?: ManageAuth | null;
  typed?: Typed;
  /** Whether "Bei wem?" is asked. */
  asksCreator: boolean;
  errors?: readonly RevokeField[];
  /** `unopened`: the link could not be read just now, which says nothing about a declaration: none was sent. */
  notice?: "limit" | "failed" | "unsure" | "unopened" | null;
  key?: string;
}

/** Whom to write to instead, on one line: the public legal notice of the creator, else the e-mail about the booking. */
async function contactLine(lang: FlowLang, legal: NamedCreator["legal"]): Promise<string> {
  const t = await getTranslations({ locale: lang, namespace: "booking.revoke" });
  const parts = legal ? [legal.name, oneLine(legal.address), legal.email, legal.phone].filter((part): part is string => typeof part === "string" && part.trim() !== "") : [];
  return parts.length > 1 ? parts.map(isolate).join(listComma(bookingLocale(lang))) : t("contactMail");
}

async function formScreen({ lang, handle, target, auth = null, typed = NOTHING, asksCreator, errors = [], notice = null, key = randomUUID() }: FormState): Promise<ManageScreen> {
  const t = await getTranslations({ locale: lang, namespace: "booking.revoke" });
  const flow = await getTranslations({ locale: lang, namespace: "booking.flow" });
  const manage = await getTranslations({ locale: lang, namespace: "booking.manage" });
  const field = {
    name: { label: t("name"), error: t("errorName") },
    contract: { label: t("contract"), hint: t("contractHint"), error: t("errorContract") },
    creator: { label: t("creator"), hint: t("creatorHint"), error: t("errorCreator") },
    email: { label: t("email"), hint: t("emailHint"), error: t("errorEmail") },
  } as const satisfies Record<RevokeField, { label: string; hint?: string; error: string }>;
  const contact = await contactLine(lang, target?.legal ?? null);
  const known = target !== null && !asksCreator;
  return {
    kind: "revoke",
    auth,
    handle,
    title: t("title"),
    intro: known ? t("intro", { name: isolate(target.name) }) : t("introOpen"),
    errorsTitle: flow("details.errorsTitle"),
    fields: REVOKE_FIELDS.filter((name) => name !== "creator" || asksCreator).map((name) => ({ ...field[name], name, value: typed[name], error: errors.includes(name) ? field[name].error : null })),
    privacy: { text: known ? t("privacy", { name: isolate(target.name) }) : t("privacyOpen"), href: `/${lang}/datenschutz#terminbuchung`, label: flow("notice.privacy") },
    statement: t("statement"),
    submit: { op: "revokeYes", label: t("submit"), variant: "primary" },
    sending: t("sending"),
    unsure: t("unsure", { contact }),
    retry: { label: manage("again"), shown: notice === "unopened" && auth !== null && "token" in auth },
    free: t("free"),
    linkyo: paymentsEnabled ? { href: `/${lang}/widerruf`, label: t("linkyo") } : null,
    key,
    messages: notice ? [{ key: notice === "unopened" ? "failed" : notice, done: false, tone: "warning", text: notice === "unopened" ? manage("failed") : t(notice, { contact }) }] : [],
  };
}

/** The creator a name leads to; a failing read must never close the form, which then asks with whom it was. */
async function named(handle: string): Promise<NamedCreator | null> {
  if (handle === "") return null;
  try {
    return await creatorNamed(serviceSupabase(), handle);
  } catch (error) {
    console.error("bookings: withdrawal form without its creator", error instanceof Error ? error.name : "unknown");
    return null;
  }
}

/** The form for a page address (the GET, and a link that opens nothing). An address nobody or more than one has is asked for. */
export async function revokeScreen(lang: FlowLang, asked: string, state: Pick<FormState, "notice" | "auth"> = {}): Promise<ManageScreen> {
  const handle = handleIn(asked);
  const target = await named(handle);
  return formScreen({ lang, handle, target, asksCreator: target === null, typed: { ...NOTHING, creator: target === null ? handle : "" }, ...state });
}

/** The creator of an opened booking, whoever has their page's name today. */
const targetOf = (row: ManageRow): NamedCreator => ({ username: row.account.username, name: row.account.display_name ?? row.account.username, legal: row.account.legal });

/** "Beratung, Dienstag, 5. Januar 2027, LY-4K7Q2M": the appointment in one line, its number last. */
function contractOf(lang: FlowLang, row: ManageRow): string {
  const locale = bookingLocale(lang);
  const day = formatLongDay(locale, dayIn(row.account.time_zone ?? ZONE, new Date(row.starts_at)));
  return [row.service_title, day, row.reference].join(listComma(locale));
}

const value = (form: FormData, name: string): string => {
  const entry = form.get(name);
  return typeof entry === "string" ? entry : "";
};

const authInput = (auth: ManageAuth) => ("token" in auth ? { token: auth.token } : { reference: auth.reference, code: auth.code });

/** What opens a booking, or null when the form carries nothing of the kind. */
function authOf(form: FormData): ManageAuth | null {
  const auth = readAuth(value(form, "token"), value(form, "reference"), value(form, "code"));
  return "token" in auth || (auth.reference !== "" && auth.code !== "") ? auth : null;
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `op=revoke`: the form, filled in from the booking the link opens; from any other link the form for the page's name. */
export async function openRevoke(lang: FlowLang, headers: Headers, form: FormData): Promise<ManageScreen> {
  const handle = handleIn(value(form, "handle"));
  const auth = authOf(form);
  try {
    const call = await actionPost(headers, "revoke", form, { unbraked: auth !== null });
    if ("ok" in call) return await revokeScreen(lang, handle, { auth, notice: call.error === "rateLimited" ? "limit" : "unopened" });
    const viewed = auth === null ? null : await runManage(call, { ...authInput(auth), action: "view" });
    if (auth === null || viewed === null || isManageRefusal(viewed)) return await revokeScreen(lang, handle);
    const { row } = viewed;
    return await formScreen({
      lang,
      auth,
      handle: row.account.username,
      target: targetOf(row),
      asksCreator: false,
      typed: { name: row.visitor.name ?? "", contract: contractOf(lang, row), creator: "", email: row.visitor.email ?? "" },
    });
  } catch (error) {
    console.error("bookings: withdrawal form failed", error instanceof Error ? error.name : "unknown");
    return revokeScreen(lang, handle, { auth, notice: "unopened" });
  }
}

/** The creator behind a sent form, for its words and the contact: the booking's own, else the one its name leads to. */
async function targetFor(call: VisitorCall | null, auth: ManageAuth | null, handle: string, creator: string): Promise<NamedCreator | null> {
  if (call !== null && auth !== null) {
    const viewed = await runManage(call, { ...authInput(auth), action: "view" });
    if (!isManageRefusal(viewed)) return targetOf(viewed.row);
  }
  return named(creator === "" ? handle : handleIn(creator));
}

/** The receipt on the page: when it came in, what was declared, and what follows (never whether a booking was found). */
async function revokedScreen(lang: FlowLang, received: Received, { link, target, handle }: { link: ManageAuth | null; target: NamedCreator | null; handle: string }): Promise<ManageScreen> {
  const t = await getTranslations({ locale: lang, namespace: "booking.revoke" });
  const manage = await getTranslations({ locale: lang, namespace: "booking.manage" });
  const locale = bookingLocale(lang);
  const at = new Date(received.receivedAt);
  const contact = received.contact ? [received.contact.email, received.contact.phone].filter((part): part is string => typeof part === "string" && part !== "") : [];
  const creator = received.creator ?? target?.name ?? handle;
  return {
    kind: "revoked",
    auth: link,
    title: t("doneTitle"),
    received: t("received", { date: formatLongDay(locale, dayIn(ZONE, at)), time: formatTime(locale, ZONE, at), zone: isolate(ZONE) }),
    lines: [
      t(received.named || link !== null ? "open" : "openUnknown"),
      received.mailed ? t("mailed", { email: isolate(received.email) }) : t("notMailed"),
      ...(received.state === null ? [] : [t(received.state)]),
    ],
    content: {
      title: t("content"),
      facts: [
        { label: t("name"), value: received.name },
        { label: t("contract"), value: received.contract },
        ...(creator === "" ? [] : [{ label: t("creator"), value: creator }]),
        { label: t("email"), value: received.email, ltr: true },
      ],
      statement: t("statement"),
    },
    contact: t("contact", { name: isolate(received.contact?.name ?? creator), contact: contact.length > 0 ? contact.map(isolate).join(listComma(locale)) : t("contactMail") }),
    back: link !== null && received.state !== null ? { op: "view", label: manage("back"), variant: "secondary" } : null,
  };
}

/** Refusals of the database that leave nothing written: a lock nobody gave up, a function that is not there. */
const NOT_TAKEN: ReadonlySet<string> = new Set(["busy_retry", "unavailable"]);

/** `op=revokeYes`: takes the declaration. Whatever stops it, the form comes back with every field as it was typed. */
export async function sendRevoke(lang: FlowLang, headers: Headers, form: FormData): Promise<ManageScreen> {
  const typed: Typed = { name: value(form, "name"), contract: value(form, "contract"), creator: value(form, "creator"), email: value(form, "email") };
  const handle = handleIn(value(form, "handle"));
  const auth = authOf(form);
  const asksCreator = form.has("creator") || (handle === "" && auth === null);
  const sent = value(form, "idempotencyKey");
  const key = GUID.test(sent) ? sent.toLowerCase() : randomUUID();
  let call: VisitorCall | null = null;
  /** What still opens the booking, as far as it is known. */
  let opens = auth;
  /** Handed to the database: from here on a failure says nothing about whether it was taken. */
  let handed = false;
  const target = () => targetFor(call, opens, handle, typed.creator).catch(() => null);
  const again = async (state: Pick<FormState, "errors" | "notice">) => formScreen({ lang, handle, target: await target(), auth, typed, asksCreator, key, ...state });
  try {
    const post = await actionPost(headers, "revoke", form, { unbraked: auth !== null || mayNameReference(typed.contract) });
    if ("ok" in post) return await again({ notice: post.error === "rateLimited" ? "limit" : "failed" });
    call = post;
    const errors = declarationErrors(typed, asksCreator);
    if (errors.length > 0) return await again({ errors });
    // A link that no longer opens anything leaves what was typed: the declaration counts by its words.
    const opened = auth === null ? null : await authorise(post, authInput(auth));
    const link = opened === null || isRefusal(opened) ? null : opened;
    if (link === null) opens = null;
    handed = true;
    const received = await withdraw(post, { key, ...typed, handle, locale: lang }, link);
    if (received.ok) return await revokedScreen(lang, received, { link: opens, target: await target(), handle });
    const field = REVOKE_FIELDS.find((name) => received.error === "invalid" && name === received.extra?.field);
    return await again(field ? { errors: [field] } : { notice: received.error === "limit" ? "limit" : NOT_TAKEN.has(received.error) ? "failed" : "unsure" });
  } catch (error) {
    console.error("bookings: withdrawal failed", error instanceof Error ? error.name : "unknown");
    return again({ notice: handed ? "unsure" : "failed" });
  }
}
