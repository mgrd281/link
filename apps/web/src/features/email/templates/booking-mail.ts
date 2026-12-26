import { blockLang, priceText } from "@/features/bookings/block-text";
import { BOOKING_LIMITS } from "@/features/bookings/limits";
import { checkVideoLink } from "@/features/bookings/video-link";
import { WITHDRAW_ZONE } from "@/features/bookings/withdraw-until";
import { COMPANY } from "@/features/legal/company";
import { bookingInvite } from "@/lib/ics";
import { CREATOR_DOMAIN } from "@/lib/page-url";
import { addDays, dayIn } from "@/lib/time/zoned-core";

import type { EmailAttachment, EmailMessage, EmailTag } from "../types";

import { agreementBlocks, readAgreement, toTheLetter, withdrawLink } from "./booking-agreement";
import {
  calendarLinks,
  clock,
  dateAt,
  dateWords,
  localeOf,
  longDay,
  numberAt,
  plain,
  recordAt,
  senderName,
  shortDay,
  span,
  textAt,
  zoneInside,
  zoneName,
  zoneOr,
  type Json,
} from "./booking-parts";
import { renderEmail, type EmailBlock, type EmailLocale, type EmailT } from "./render";

/**
 * The booking e-mails (ADR 0110 §10, §11, §13, §17; plan B5 item 4): one pure function from an outbox row (its kind,
 * recipient and snapshot, as `booking_notifications` stores it) to the message. The outbox adds what only the server
 * knows: the manage link and code (derived from `BOOKING_TOKEN_SECRET`), the sender address and the site's origin.
 *
 * - Visitor e-mails are in the visitor's language and zone (the zone is named), from "<Name> über Linkyo", with a
 *   Reply-To only when the creator verified and switched it on (else the creator's contact as their legal notice gives
 *   it); the reference in every one, the manage link and the manage code wherever the outbox gives them, §17's notice and
 *   the way to the privacy policy's part about bookings: whoever a creator enters reads there first who has their data.
 * - E-mails to the creator are in `owner_locale` and the creator's zone, from "Linkyo", with the visitor's details and
 *   the dashboard link; never a manage link.
 * - Every creator text and the visitor's name go through `stripLinks`, but for what was agreed for a paid appointment
 *   (its name and its place, too), which stays to the letter with every address as text; the only creator address is a
 *   checked video link. "Diskrete E-Mails" keep the service out of the subject and the preview: a hidden preheader (the lead) opens
 *   the body, and the "What" line comes after the time, the place and the price. No promotional line, no remote
 *   content, no tracking, no `.ics` link: the invite is attached (REQUEST on confirm and move, CANCEL on cancel), named
 *   in the mail's language, and the add-to-calendar links carry title, time and place only.
 * - A cancelled or declined appointment is no longer offered for a change: its button opens the booking, and the
 *   place is named without the creator's promise to call or send a link. A reminder sent after the cut-off says the
 *   change goes through the creator now (B5 review F2, F4).
 * - "We cannot read your calendar" (`calendar_stale`, slice 7) is about no booking: it names the calendar by its label
 *   and server, never by its address (the row holds none), and says what the creator's page does meanwhile.
 * - A paid appointment has an `agreement`: its confirmation is the confirmation of the contract on a durable medium
 *   (§ 312f BGB, ADR 0143) with the price, the terms and the trader as agreed, what the visitor declared, the end of the
 *   right to withdraw and the law's notice and form in full (./booking-agreement.ts). Every later e-mail about it keeps
 *   the way to "Vertrag widerrufen" as long as there is a right to withdraw.
 * - A declaration of withdrawal (§ 356a BGB) has two e-mails: the visitor's receipt (`withdrawal`: what arrived and when)
 *   and the creator's (`owner_withdrawal`). Neither is about a row of a booking: they are made from their snapshot, with no
 *   manage link and no code, and what the visitor typed loses its links (`plain`), but for a page of ours; the page keeps
 *   it as typed, and so does the one to Linkyo about a creator nobody could name.
 * - Nothing depends on the clock but the invite's DTSTAMP, so the subject of a row is the same every time it is
 *   rendered (the outbox searches TEM by it, MAIL-1).
 */

export const BOOKING_MAIL_KINDS = [
  "confirmation",
  "request_received",
  "code",
  "updated",
  "cancelled",
  "declined",
  "reminder",
  "link_resend",
  "owner_new",
  "owner_request",
  "owner_changed",
  "owner_cancelled",
  "notify_email_code",
  "calendar_stale",
  "withdrawal",
  "owner_withdrawal",
] as const;
export type BookingMailKind = (typeof BOOKING_MAIL_KINDS)[number];

export const isBookingMailKind = (kind: string): kind is BookingMailKind => (BOOKING_MAIL_KINDS as readonly string[]).includes(kind);

/** The manage page's link (the token in the fragment) and the 10-character code for the code form. */
export interface ManageAccess {
  link: string;
  code: string;
}

export interface BookingMailInput {
  kind: BookingMailKind;
  recipient: "visitor" | "owner";
  /** The outbox row's snapshot exactly as SQL stores it (`booking_snapshot` and the writer's extras). */
  snapshot: Record<string, unknown>;
  /** Visitor e-mails about one booking, when the outbox gives it. */
  manage?: ManageAccess | undefined;
  /** `link_resend`: the access of each listed booking. */
  manageFor?: ((bookingId: string, tokenVersion: number) => ManageAccess) | undefined;
  /** Linkyo's origin, e.g. "https://linkyo.app" (the dashboard link and the manage page's address). */
  site: string;
  /** BOOKING_EMAIL_FROM, a bare address: the invite's ORGANIZER. */
  sender: string;
  /** Linkyo's own hosts, which a video link may not point at. */
  ownHosts: readonly string[];
  /** Only the invite's DTSTAMP. */
  now: Date;
}

/** The snapshot cannot make an e-mail (no address, no booking): the outbox fails the row for good. */
export class BookingMailError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BookingMailError";
  }
}

const TAGS: Record<BookingMailKind, EmailTag> = {
  confirmation: "booking-confirmation",
  request_received: "booking-request",
  code: "booking-code",
  updated: "booking-updated",
  cancelled: "booking-cancelled",
  declined: "booking-declined",
  reminder: "booking-reminder",
  link_resend: "booking-link",
  owner_new: "booking-owner-new",
  owner_request: "booking-owner-request",
  owner_changed: "booking-owner-changed",
  owner_cancelled: "booking-owner-cancelled",
  notify_email_code: "booking-notify-code",
  calendar_stale: "booking-calendar-stale",
  withdrawal: "booking-withdrawal",
  owner_withdrawal: "booking-owner-withdrawal",
};

const HEADERS = { "Auto-Submitted": "auto-generated" } as const;

/** The e-mail's language: the visitor's or the creator's (`owner_locale`), else the row's own, else German. */
export function bookingMailLocale(input: Pick<BookingMailInput, "kind" | "recipient" | "snapshot">): EmailLocale {
  const side = input.recipient === "owner" ? recordAt(input.snapshot, "owner") : recordAt(input.snapshot, "visitor");
  return localeOf(textAt(side, "locale")) ?? localeOf(textAt(input.snapshot, "locale")) ?? "de";
}

interface Booking {
  id: string;
  reference: string;
  sequence: number;
  start: Date;
  end: Date;
  minutes: number;
  service: string;
  priceMode: string | null;
  priceCents: number | null;
  currency: string;
  placeKind: string | null;
  placeLabel: string | null;
  placeDetail: string | null;
  expiresAt: Date | null;
  source: string | null;
}

interface Owner {
  username: string | null;
  displayName: string | null;
  email: string | null;
  zone: string;
  discreet: boolean;
  replyTo: string | null;
  policy: string | null;
  paymentNote: string | null;
  cancelUntil: number | null;
  legal: { name: string | null; address: string | null; email: string | null } | null;
}

interface Visitor {
  name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  note: string | null;
  zone: string | null;
}

const ADDRESS = /^[^\s@<>]+@[^\s@<>]+$/;
const addressOr = (value: string | null, what: string): string => {
  if (value === null || !ADDRESS.test(value.trim())) throw new BookingMailError(`booking e-mail: no ${what} address`);
  return value.trim();
};

function readBooking(snapshot: Json): Booking {
  const b = recordAt(snapshot, "booking");
  const id = textAt(b, "id");
  const reference = textAt(b, "reference");
  const start = dateAt(b, "startsAt");
  const end = dateAt(b, "endsAt");
  if (b === null || id === null || reference === null || start === null || end === null) throw new BookingMailError("booking e-mail: the snapshot holds no booking");
  return {
    id,
    reference,
    sequence: numberAt(b, "sequence") ?? 0,
    start,
    end,
    minutes: numberAt(b, "minutes") ?? Math.round((end.getTime() - start.getTime()) / 60_000),
    service: textAt(b, "serviceTitle") ?? "",
    priceMode: textAt(b, "priceMode"),
    priceCents: numberAt(b, "priceCents"),
    currency: textAt(b, "currency") ?? "EUR",
    placeKind: textAt(b, "placeKind"),
    placeLabel: textAt(b, "placeLabel"),
    placeDetail: textAt(b, "placeDetail"),
    expiresAt: dateAt(b, "expiresAt"),
    source: textAt(b, "source"),
  };
}

function readOwner(snapshot: Json): Owner {
  const o = recordAt(snapshot, "owner");
  const legal = recordAt(o, "legal");
  const policy = textAt(o, "policy");
  const note = textAt(o, "paymentNote");
  return {
    username: textAt(o, "username"),
    displayName: textAt(o, "displayName"),
    email: textAt(o, "email"),
    zone: zoneOr(textAt(o, "timeZone")),
    discreet: o?.discreet === true,
    replyTo: textAt(o, "replyTo"),
    policy,
    paymentNote: note,
    cancelUntil: numberAt(o, "cancelUntilMinutes"),
    legal: legal === null ? null : { name: textAt(legal, "name"), address: textAt(legal, "address"), email: textAt(legal, "email") },
  };
}

function readVisitor(snapshot: Json): Visitor {
  const v = recordAt(snapshot, "visitor");
  return { name: textAt(v, "name"), email: textAt(v, "email"), phone: textAt(v, "phone"), address: textAt(v, "address"), note: textAt(v, "note"), zone: textAt(v, "timeZone") };
}

/** The creator's name in a body: the display name, else the username, as plain text. */
const creatorName = (owner: Owner, locale: EmailLocale): string => plain(owner.displayName ?? owner.username ?? "Linkyo", locale);

/** "Mila Sol über Linkyo" for visitor e-mails (§10's From name), "Linkyo" when no name passes. */
function visitorFrom(owner: Owner, t: EmailT): string {
  const name = senderName(owner.displayName, owner.username);
  return name === null ? "Linkyo" : t("booking.ics.organizer", { name });
}

function priceWords(booking: Booking, locale: EmailLocale, t: EmailT): string | null {
  const lang = blockLang(locale);
  switch (booking.priceMode) {
    case "free":
      return t("email.booking.priceFree");
    case "on_request":
      return t("email.booking.priceOnRequest");
    case "fixed":
    case "from": {
      if (booking.priceCents === null) return null;
      const price = priceText(lang, booking.priceCents, booking.currency);
      return booking.priceMode === "from" ? t("email.booking.priceFrom", { price }) : price;
    }
    default:
      return null;
  }
}

/** The invite's LOCATION and the calendar links' place: every creator or visitor text without its links (§10), or as `words` writes it. */
function invitePlace(booking: Booking, visitor: Visitor, t: EmailT, locale: EmailLocale, words = (text: string) => plain(text, locale)): string {
  switch (booking.placeKind) {
    case "studio":
      return [booking.placeLabel, booking.placeDetail].filter((part): part is string => part !== null).map(words).join(", ");
    case "visit":
      return visitor.address !== null ? plain(visitor.address, locale) : words(booking.placeLabel ?? "");
    case "video":
      return t("booking.ics.video");
    default:
      return t("booking.ics.phone");
  }
}

/**
 * Where it happens, for the visitor (`who: "visitor"`) or the creator. `over`: the appointment no longer takes place
 * (cancelled, declined), so the place is only named, without a video link or the creator's promise to call. `words`:
 * the creator's own, where they were agreed, stay to the letter; an address the visitor typed never does.
 */
function whereBlocks(input: { booking: Booking; visitor: Visitor; name: string; visitorName: string; locale: EmailLocale; t: EmailT; ownHosts: readonly string[]; who: "visitor" | "owner"; over?: boolean; words?: (text: string) => string }): EmailBlock[] {
  const { booking, visitor, name, visitorName, locale, t, ownHosts, who, words = (text: string) => plain(text, locale) } = input;
  if (input.over === true) return [{ kind: "text", text: t("email.booking.where", { place: invitePlace(booking, visitor, t, locale, words) }) }];
  const label = words(booking.placeLabel ?? "");
  const detail = booking.placeDetail === null ? null : words(booking.placeDetail);
  const line = (place: string): EmailBlock => ({ kind: "text", text: t("email.booking.where", { place }) });
  switch (booking.placeKind) {
    case "studio":
      return [line(detail === null ? label : t("email.booking.studio", { label, detail }))];
    case "visit":
      // The address the visitor typed goes back to them (it is their own) and to the creator.
      return [line(visitor.address !== null ? t("email.booking.visit", { address: plain(visitor.address, locale) }) : t("email.booking.visitArea", { area: detail ?? label }))];
    case "video": {
      const checked = booking.placeDetail === null ? null : checkVideoLink(booking.placeDetail, ownHosts);
      if (checked?.ok) return [{ kind: "link", before: t("email.booking.videoBefore"), label: checked.host.replace(/^www\./, ""), href: checked.url }];
      return [{ kind: "text", text: who === "visitor" ? t("email.booking.videoLater", { name }) : t("email.booking.videoOwner", { visitor: visitorName }) }];
    }
    default:
      if (who === "visitor") return [{ kind: "text", text: visitor.phone !== null ? t("email.booking.phoneVisitor", { name }) : t("email.booking.phoneVisitorNoNumber", { name }) }];
      return [{ kind: "text", text: visitor.phone !== null ? t("email.booking.phoneOwner", { visitor: visitorName, phone: visitor.phone }) : t("email.booking.phoneOwnerNoNumber", { visitor: visitorName }) }];
  }
}

function whenLines(booking: Booking, locale: EmailLocale, zone: string, t: EmailT): string[] {
  return [
    t("email.booking.when", { date: longDay(booking.start, locale, zone), start: clock(booking.start, locale, zone), end: clock(booking.end, locale, zone) }),
    t("email.booking.zone", { zone: zoneName(booking.start, locale, zone) }),
  ];
}

function duration(booking: Booking, t: EmailT): string {
  return t("email.booking.duration", { duration: span(t, booking.minutes) });
}

/** The subject; a request that lapsed has its own, since the creator never declined it (B5 review F5). */
function subjectOf(kind: BookingMailKind, booking: Booking, owner: Owner, locale: EmailLocale, zone: string, t: EmailT, lapsed = false): string {
  const date = shortDay(booking.start, locale, zone);
  const key = lapsed ? "declinedLapsed" : kind;
  if (owner.discreet) return t(`email.booking.subjectDiscreet.${key}`, { date });
  return t(`email.booking.subject.${key}`, { service: plain(booking.service, locale), date });
}

/** The invite's file name in the mail's language, ASCII only (B5 review F14). */
const FILE_NAMES: Record<EmailLocale, Record<"REQUEST" | "CANCEL", string>> = {
  de: { REQUEST: "termin.ics", CANCEL: "absage.ics" },
  en: { REQUEST: "appointment.ics", CANCEL: "cancellation.ics" },
  ar: { REQUEST: "appointment.ics", CANCEL: "cancellation.ics" },
};

function attachment(ics: string, method: "REQUEST" | "CANCEL", locale: EmailLocale): EmailAttachment {
  return { name: FILE_NAMES[locale][method], type: `text/calendar; method=${method}; charset=UTF-8`, content: new TextEncoder().encode(ics) };
}

/**
 * The visitor's closing parts: the reference, the manage link and code, the contact, §17's notice and the privacy link.
 * `open`: the button only opens the booking (it is over, or past the cut-off), never "change or cancel".
 */
function visitorClose(input: { booking: Pick<Booking, "reference"> | null; owner: Owner; name: string; manage: ManageAccess | undefined; site: string; locale: EmailLocale; t: EmailT; open?: boolean }): EmailBlock[] {
  const { booking, owner, name, manage, site, locale, t } = input;
  const blocks: EmailBlock[] = [];
  if (booking !== null) blocks.push({ kind: "text", text: t("email.booking.reference", { reference: booking.reference }) });
  if (manage !== undefined) {
    blocks.push({ kind: "button", label: t(input.open === true ? "email.booking.manageOpen" : "email.booking.manage"), href: manage.link });
    blocks.push({ kind: "lines", lines: [t("email.booking.manageCode", { code: manage.code }), t("email.booking.manageWithout", { address: `${site.replace(/\/$/, "")}/${locale}/termin` })] });
  }
  blocks.push(...contactBlocks(owner, name, site, locale, t));
  return blocks;
}

function contactBlocks(owner: Owner, name: string, site: string, locale: EmailLocale, t: EmailT): EmailBlock[] {
  const blocks: EmailBlock[] = [];
  if (owner.replyTo !== null && ADDRESS.test(owner.replyTo)) blocks.push({ kind: "text", text: t("email.booking.contactReply", { name }) });
  else if (owner.legal !== null) {
    // The legal notice's name and address as plain text; its e-mail as the notice gives it (an address, never a link).
    const email = owner.legal.email !== null && ADDRESS.test(owner.legal.email.trim()) ? owner.legal.email.trim() : null;
    const contact = [owner.legal.name === null ? null : plain(owner.legal.name, locale), owner.legal.address === null ? null : plain(owner.legal.address, locale), email].filter((part): part is string => part !== null && part !== "");
    if (contact.length > 0) blocks.push({ kind: "text", text: t("email.booking.contactLegal", { name, contact: contact.join(" · ") }) });
  }
  const address = owner.legal?.address ?? null;
  blocks.push({ kind: "note", text: address === null ? t("email.booking.notice", { name }) : t("email.booking.noticeAddress", { name, address: plain(address, locale) }) });
  blocks.push({ kind: "link", label: t("email.booking.privacy"), href: `${site.replace(/\/$/, "")}/${locale}/datenschutz#terminbuchung` });
  return blocks;
}

/** A visitor e-mail's From name and Reply-To (only a verified, switched-on address). */
function visitorHeaders(owner: Owner, t: EmailT): Pick<EmailMessage, "fromName" | "replyTo" | "headers"> {
  return { fromName: visitorFrom(owner, t), ...(owner.replyTo !== null && ADDRESS.test(owner.replyTo) ? { replyTo: owner.replyTo } : {}), headers: HEADERS };
}

function visitorMail(input: BookingMailInput, kind: Exclude<BookingMailKind, "code" | "link_resend" | "notify_email_code" | "calendar_stale" | "withdrawal" | `owner_${string}`>, locale: EmailLocale, t: EmailT): EmailMessage {
  const { snapshot } = input;
  const booking = readBooking(snapshot);
  const owner = readOwner(snapshot);
  const visitor = readVisitor(snapshot);
  const to = addressOr(visitor.email, "visitor");
  const zone = zoneOr(visitor.zone, owner.zone);
  const name = creatorName(owner, locale);
  const visitorName = visitor.name === null ? "" : plain(visitor.name, locale);
  const service = plain(booking.service, locale);
  const reason = textAt(snapshot, "reason");
  const message = textAt(snapshot, "message");
  const agreement = readAgreement(snapshot);
  if (agreement === null && recordAt(snapshot, "agreement") !== null) throw new BookingMailError("booking e-mail: the row's agreement cannot be read");
  // What was agreed stays agreed: a later change of the creator's texts is not part of this contract.
  const ofToday = (text: string | null) => (text === null ? null : plain(text, locale));
  const policy = agreement === null ? ofToday(owner.policy) : agreement.policy;
  const paymentNote = agreement === null ? ofToday(owner.paymentNote) : agreement.paymentNote;
  const agreed = agreement === null ? {} : { words: toTheLetter };

  const lead = ((): string => {
    switch (kind) {
      case "confirmation":
        if ("message" in snapshot) return t("email.booking.lead.confirmationAccepted", { name });
        return booking.source === "owner" ? t("email.booking.lead.confirmationOwner", { name }) : t("email.booking.lead.confirmation", { name });
      case "cancelled":
        if (reason === "owner") return t("email.booking.lead.cancelledOwner", { name });
        if (reason === "account_deleted") return t("email.booking.lead.cancelledAccount", { name });
        if (reason !== null) return t("email.booking.lead.cancelledTeam", { name });
        return t("email.booking.lead.cancelled", { name });
      case "declined":
        return reason === "lapsed" ? t("email.booking.lead.declinedLapsed", { name }) : t("email.booking.lead.declined", { name });
      default:
        return t(`email.booking.lead.${kind}`, { name });
    }
  })();

  const what = [t("email.booking.what", { service: agreed.words?.(booking.service) ?? service }), ...(kind === "confirmation" && agreement !== null && agreement.description !== null ? [t("email.booking.agreement.description", { text: agreement.description })] : [])];
  const over = kind === "cancelled" || kind === "declined";
  const live = !over;
  // A reminder that goes out after the cut-off (a short lead, a long cut-off) no longer invites a change (F4).
  const reminderMinutes = numberAt(snapshot, "reminderMinutes");
  const pastCutoff = kind === "reminder" && reminderMinutes !== null && owner.cancelUntil !== null && reminderMinutes <= owner.cancelUntil;
  const blocks: EmailBlock[] = [{ kind: "text", text: lead }];
  if (message !== null) blocks.push({ kind: "text", text: t("email.booking.message", { name }) }, { kind: "quote", text: plain(message, locale) });
  // Discreet: the service comes after the time, the place and the price, out of the preview (F1).
  blocks.push({ kind: "lines", lines: [...(owner.discreet ? [] : what), ...whenLines(booking, locale, zone, t), duration(booking, t), t("email.booking.with", { name })] });
  blocks.push(...whereBlocks({ booking, visitor, name, visitorName, locale, t, ownHosts: input.ownHosts, who: "visitor", over, ...agreed }));
  if (live) {
    const price = priceWords(booking, locale, t);
    const total = kind === "confirmation" && agreement !== null ? t("email.booking.agreement.total", { price: priceText(blockLang(locale), agreement.priceCents, agreement.currency) }) : null;
    const lines = [...(total !== null ? [total] : price === null ? [] : [t("email.booking.price", { price })]), ...(paymentNote === null ? [] : [t("email.booking.payment", { note: paymentNote })]), t("email.booking.paidDirect", { name })];
    blocks.push({ kind: "lines", lines });
  }
  if (owner.discreet) blocks.push({ kind: "lines", lines: what });

  const attachments: EmailAttachment[] = [];
  const location = invitePlace(booking, visitor, t, locale);
  if (kind === "confirmation" || kind === "updated" || kind === "cancelled") {
    const method = kind === "cancelled" ? "CANCEL" : "REQUEST";
    const description = [...(input.manage !== undefined && kind !== "cancelled" ? [t("booking.ics.manage", { link: input.manage.link })] : []), t("booking.ics.reference", { reference: booking.reference })].join("\n");
    const ics = bookingInvite({
      method,
      uid: booking.id,
      sequence: booking.sequence,
      stamp: input.now,
      start: booking.start,
      end: booking.end,
      summary: `${service} · ${name}`,
      location,
      description,
      organizer: { name: t("booking.ics.organizer", { name: senderName(owner.displayName, owner.username) ?? "Linkyo" }), email: input.sender },
      attendee: { ...(visitorName !== "" ? { name: visitorName } : {}), email: to },
    });
    attachments.push(attachment(ics, method, locale));
  }
  if (kind === "confirmation" || kind === "updated") {
    const links = calendarLinks({ title: `${service} · ${name}`, start: booking.start, end: booking.end, location });
    blocks.push(
      { kind: "text", text: t("email.booking.calendar") },
      { kind: "link", label: t("email.booking.google"), href: links.google },
      { kind: "link", label: t("email.booking.outlook"), href: links.outlook },
      { kind: "link", label: t("email.booking.office"), href: links.office },
      { kind: "text", text: t("email.booking.calendarAttached") },
    );
  }
  if (kind === "cancelled") blocks.push({ kind: "text", text: t("email.booking.calendarCancel") });
  if (live) {
    if (policy !== null) blocks.push({ kind: "text", text: t("email.booking.policy", { name }) }, { kind: "quote", text: policy });
    if (pastCutoff) blocks.push({ kind: "text", text: t("email.booking.cutoffPassed", { name }) });
    else if (owner.cancelUntil !== null) blocks.push({ kind: "text", text: owner.cancelUntil > 0 ? t("email.booking.cutoff", { span: span(t, owner.cancelUntil) }) : t("email.booking.cutoffNone") });
  }
  const contract = agreement === null || kind === "declined" ? null : agreementBlocks({ agreement, live, name, link: withdrawLink(input.site, locale, agreement.username, input.manage?.link), site: input.site, zone, locale, t });
  if (contract !== null) blocks.push(...(kind === "confirmation" ? contract.terms : contract.link));
  blocks.push(...visitorClose({ booking, owner, name, manage: input.manage, site: input.site, locale, t, open: over || pastCutoff }));
  if (contract !== null && kind === "confirmation") blocks.push(...contract.notice);

  const subject = subjectOf(kind, booking, owner, locale, zone, t, kind === "declined" && reason === "lapsed");
  const mail = renderEmail({ to, subject, locale, tag: TAGS[kind], blocks, t, signature: t("email.booking.signature", { name }), ...(owner.discreet ? { preheader: lead } : {}) });
  return { ...mail, ...visitorHeaders(owner, t), ...(attachments.length > 0 ? { attachments } : {}) };
}

function ownerMail(input: BookingMailInput, kind: "owner_new" | "owner_request" | "owner_changed" | "owner_cancelled", locale: EmailLocale, t: EmailT): EmailMessage {
  const { snapshot } = input;
  const booking = readBooking(snapshot);
  const owner = readOwner(snapshot);
  const visitor = readVisitor(snapshot);
  const to = addressOr(owner.email, "creator");
  const zone = owner.zone;
  const name = creatorName(owner, locale);
  const visitorName = visitor.name === null ? (visitor.email ?? "—") : plain(visitor.name, locale);
  const service = plain(booking.service, locale);
  // The button and the invite open this booking in the dashboard (`?booking=`, F12).
  const dashboard = `${input.site.replace(/\/$/, "")}/${locale}/app/bookings?booking=${encodeURIComponent(booking.id)}`;
  // Cancelled by the Linkyo team for the visitor or the creator (admin_booking_cancel), not by the visitor.
  const byTeam = kind === "owner_cancelled" && textAt(snapshot, "reason") === "team";
  const lead = t(`email.booking.lead.${byTeam ? "owner_cancelledTeam" : kind}`, { visitor: visitorName });
  const what = t("email.booking.what", { service });

  const blocks: EmailBlock[] = [{ kind: "text", text: lead }];
  blocks.push({ kind: "lines", lines: [...(owner.discreet ? [] : [what]), ...whenLines(booking, locale, zone, t), duration(booking, t)] });
  blocks.push(...whereBlocks({ booking, visitor, name, visitorName, locale, t, ownHosts: input.ownHosts, who: "owner" }));
  const price = priceWords(booking, locale, t);
  if (price !== null) blocks.push({ kind: "text", text: t("email.booking.price", { price }) });
  if (owner.discreet) blocks.push({ kind: "text", text: what });
  // A request lapses on its own: say by when to answer, in the creator's zone (named above).
  if (kind === "owner_request" && booking.expiresAt !== null) {
    blocks.push({ kind: "text", text: t("email.booking.answerBy", { date: longDay(booking.expiresAt, locale, zone), time: clock(booking.expiresAt, locale, zone) }) });
  }
  const details = [
    ...(visitor.name === null ? [] : [t("email.booking.visitorName", { name: visitor.name.trim() })]),
    ...(visitor.email === null ? [] : [t("email.booking.visitorEmail", { email: visitor.email })]),
    ...(visitor.phone === null ? [] : [t("email.booking.visitorPhone", { phone: visitor.phone })]),
    ...(visitor.address === null ? [] : [t("email.booking.visitorAddress", { address: visitor.address.trim() })]),
    ...(visitor.note === null ? [] : [t("email.booking.visitorNote", { note: visitor.note.trim() })]),
  ];
  if (details.length > 0) blocks.push({ kind: "heading", text: t("email.booking.visitorHeading") }, { kind: "lines", lines: details });
  // The reason the visitor gave on the manage page ("{name} sieht, was du hier schreibst"), without its links (F3).
  const visitorReason = kind === "owner_cancelled" ? textAt(snapshot, "visitorReason") : null;
  if (visitorReason !== null) blocks.push({ kind: "text", text: t("email.booking.visitorReason", { visitor: visitorName }) }, { kind: "quote", text: plain(visitorReason, locale) });
  blocks.push({ kind: "text", text: t("email.booking.reference", { reference: booking.reference }) });
  blocks.push({ kind: "button", label: t("email.booking.dashboard"), href: dashboard });

  const attachments: EmailAttachment[] = [];
  if (kind !== "owner_request") {
    const method = kind === "owner_cancelled" ? "CANCEL" : "REQUEST";
    const ics = bookingInvite({
      method,
      uid: booking.id,
      sequence: booking.sequence,
      stamp: input.now,
      start: booking.start,
      end: booking.end,
      summary: `${service} · ${visitorName}`,
      location: invitePlace(booking, visitor, t, locale),
      // The creator's copy: the dashboard link, never the manage link (EW13).
      description: [dashboard, t("booking.ics.reference", { reference: booking.reference })].join("\n"),
      organizer: { name: t("booking.ics.organizer", { name: senderName(owner.displayName, owner.username) ?? "Linkyo" }), email: input.sender },
      attendee: { email: to },
    });
    attachments.push(attachment(ics, method, locale));
  }

  const mail = renderEmail({ to, subject: subjectOf(kind, booking, owner, locale, zone, t), locale, tag: TAGS[kind], blocks, t, signature: t("email.booking.signatureOwner"), ...(owner.discreet ? { preheader: lead } : {}) });
  return { ...mail, fromName: t("email.booking.fromOwner"), headers: HEADERS, ...(attachments.length > 0 ? { attachments } : {}) };
}

function codeMail(input: BookingMailInput, locale: EmailLocale, t: EmailT): EmailMessage {
  const { snapshot } = input;
  const booking = readBooking(snapshot);
  const owner = readOwner(snapshot);
  const visitor = readVisitor(snapshot);
  const to = addressOr(visitor.email, "visitor");
  const code = textAt(snapshot, "code");
  if (code === null || !/^\d{6}$/.test(code)) throw new BookingMailError("booking e-mail: the code row holds no code");
  const zone = zoneOr(visitor.zone, owner.zone);
  const name = creatorName(owner, locale);
  const blocks: EmailBlock[] = [{ kind: "text", text: t("email.booking.lead.code", { name }) }, { kind: "heading", text: code }];
  if (booking.expiresAt !== null) blocks.push({ kind: "text", text: t("email.booking.codeValid", { time: clock(booking.expiresAt, locale, zone), zone: zoneName(booking.expiresAt, locale, zone) }) });
  const what = t("email.booking.what", { service: plain(booking.service, locale) });
  blocks.push({ kind: "lines", lines: owner.discreet ? [...whenLines(booking, locale, zone, t), what] : [what, ...whenLines(booking, locale, zone, t)] });
  blocks.push({ kind: "text", text: t("email.booking.codeIgnore") });
  blocks.push(...visitorClose({ booking, owner, name, manage: undefined, site: input.site, locale, t }));
  const mail = renderEmail({ to, subject: t("email.booking.subject.code", { name }), locale, tag: TAGS.code, blocks, t, signature: t("email.booking.signature", { name }) });
  return { ...mail, ...visitorHeaders(owner, t) };
}

function notifyCodeMail(input: BookingMailInput, locale: EmailLocale, t: EmailT): EmailMessage {
  const { snapshot } = input;
  const to = addressOr(textAt(snapshot, "email"), "notification");
  const code = textAt(snapshot, "code");
  if (code === null || !/^\d{6}$/.test(code)) throw new BookingMailError("booking e-mail: the code row holds no code");
  const expires = dateAt(snapshot, "expiresAt");
  const zone = "Europe/Berlin";
  const blocks: EmailBlock[] = [{ kind: "text", text: t("email.booking.lead.notify_email_code") }, { kind: "heading", text: code }];
  if (expires !== null) blocks.push({ kind: "text", text: t("email.booking.codeValid", { time: clock(expires, locale, zone), zone: zoneName(expires, locale, zone) }) });
  blocks.push({ kind: "text", text: t("email.booking.codeIgnore") });
  const mail = renderEmail({ to, subject: t("email.booking.subject.notify_email_code"), locale, tag: TAGS.notify_email_code, blocks, t, signature: t("email.booking.signatureOwner") });
  return { ...mail, fromName: t("email.booking.fromOwner"), headers: HEADERS };
}

/** A server's name as SQL stores it (`connections.host`): never a scheme, a port or a path. */
const HOST = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/;
/** A calendar added without a name is called after its server, cut to this length (`booking_calendar_add`). */
const LABEL_MAX = 40;
/**
 * A server's name that stays text: mail clients make a link of any "example.org" they find, and nobody should open
 * their calendar's server from this e-mail. The zero-width non-joiner before each dot stops them and shows nowhere.
 */
const unlinked = (host: string): string => host.replaceAll(".", "\u200c.");
/** Marks that turn or end a run of text: in a label they would reorder the sentence around it. */
const BIDI_MARKS = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;

/** A calendar nobody could read for hours (ADR 0110 §11, §12): since when, which one, what the page does, what to do. */
function staleMail(input: BookingMailInput, locale: EmailLocale, t: EmailT): EmailMessage {
  const { snapshot } = input;
  const owner = readOwner(snapshot);
  const to = addressOr(owner.email, "creator");
  const calendar = recordAt(snapshot, "calendar");
  const typed = textAt(calendar, "label");
  const host = textAt(calendar, "host");
  const since = dateAt(calendar, "since");
  if (typed === null || host === null || !HOST.test(host) || since === null) throw new BookingMailError("booking e-mail: the row names no calendar");
  // The server standing in for the name is no creator's link to remove.
  const named = typed === host.slice(0, LABEL_MAX) ? unlinked(typed) : plain(typed.replace(BIDI_MARKS, ""), locale);
  // An Arabic e-mail sets every value apart (`isolating`); a German or English one only a name of the other direction.
  const label = locale !== "ar" && RIGHT_TO_LEFT.test(named) ? `${FSI}${named}${PDI}` : named;
  const day = longDay(since, locale, owner.zone);
  const time = clock(since, locale, owner.zone);
  const at = locale === "ar" ? `${day}، ${time}` : locale === "de" ? `${day}, ${time} Uhr` : `${day}, ${time}`;
  const meanwhile = t(`email.booking.calendarStale.${textAt(snapshot, "busyStale") === "closed" ? "closed" : "open"}`);
  // Never read, or not for 30 days, when the purge deletes the copy (`booking_purge`): not only what is new is missing then.
  const lead = calendar?.known === false ? "calendarStaleUnknown" : "calendar_stale";
  const blocks: EmailBlock[] = [
    { kind: "text", text: t(`email.booking.lead.${lead}`, { since: at, label, host: unlinked(host) }) },
    { kind: "text", text: meanwhile },
    { kind: "text", text: t("email.booking.calendarStale.action") },
    // The options' calendar group; its anchor is the same in every language.
    { kind: "button", label: t("email.booking.calendarStale.button"), href: `${input.site.replace(/\/$/, "")}/${locale}/app/bookings/options#kalender` },
    { kind: "text", text: t("email.booking.calendarStale.once") },
  ];
  // Discreet: the preview says what the page does, not which calendar it is.
  const mail = renderEmail({ to, subject: t("email.booking.subject.calendar_stale"), locale, tag: TAGS.calendar_stale, blocks, t, signature: t("email.booking.signatureOwner"), ...(owner.discreet ? { preheader: meanwhile } : {}) });
  return { ...mail, fromName: t("email.booking.fromOwner"), headers: HEADERS };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A declaration of withdrawal as `booking_withdraw` hands it over: the words as typed, when it arrived, what it did. */
interface Declaration {
  receivedAt: Date;
  name: string;
  contract: string;
  creator: string | null;
  email: string;
  locale: EmailLocale;
  sure: boolean;
  outcome: string | null;
  stays: boolean;
  reference: string | null;
  refundBy: string | null;
}

function readDeclaration(snapshot: Json): Declaration {
  const w = recordAt(snapshot, "withdrawal");
  const receivedAt = dateAt(w, "receivedAt");
  const name = textAt(w, "name");
  const contract = textAt(w, "contract");
  const email = textAt(w, "email");
  if (w === null || receivedAt === null || name === null || contract === null || email === null) throw new BookingMailError("booking e-mail: the row holds no withdrawal");
  return {
    receivedAt,
    name,
    contract,
    creator: textAt(w, "creator"),
    email,
    locale: localeOf(textAt(w, "locale")) ?? "de",
    sure: w.sure === true,
    outcome: w.sure === true ? textAt(w, "outcome") : null,
    stays: w.stays === true,
    reference: textAt(w, "reference"),
    refundBy: DAY.exec(textAt(w, "refundBy") ?? "")?.[0] ?? null,
  };
}

/** The address of a page of ours, alone ("https://linkyo.app/de/mila"): it says who is meant and leads nowhere else. */
function ownPage(typed: string, ownHosts: readonly string[]): boolean {
  const [host = "", ...path] = typed.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/");
  return [CREATOR_DOMAIN, ...ownHosts].includes(host) && /^((de|en|ar|u|b)\/)?@?[a-z0-9._-]+\/?$/.test(path.join("/"));
}

/**
 * What was declared, the sentence in the language it was declared in: the content § 356a (4) BGB wants confirmed. Anybody
 * can have the two e-mails sent, so the words lose their links; a page of ours stays. `whole` is the one to Linkyo, which
 * has to find out who is meant: every word is there, and no link.
 */
function declarationBlocks(declared: Declaration, { locale, t, ownHosts, whole = false }: { locale: EmailLocale; t: EmailT; ownHosts: readonly string[]; whole?: boolean }): EmailBlock[] {
  const typed = (text: string) => (whole || ownPage(text, ownHosts) ? toTheLetter(text) : plain(text, locale));
  const said = t(`email.booking.withdrawal.statementWords.${declared.locale}`);
  return [
    { kind: "text", text: t("email.booking.withdrawal.content") },
    {
      kind: "list",
      items: [
        // An Arabic e-mail sets every value apart (`isolating`); here only a sentence of the other direction.
        t("email.booking.withdrawal.statement", { statement: locale !== "ar" && declared.locale === "ar" ? `${FSI}${said}${PDI}` : said }),
        t("email.booking.withdrawal.name", { name: typed(declared.name) }),
        t("email.booking.withdrawal.appointment", { contract: typed(declared.contract) }),
        ...(declared.creator === null ? [] : [t("email.booking.withdrawal.with", { creator: typed(declared.creator) })]),
        t("email.booking.withdrawal.address", { email: declared.email }),
      ],
    },
  ];
}

/** The booking a withdrawal cancelled, taken out of a calendar. */
function withdrawnInvite(input: { booking: Booking; visitor: Visitor; owner: Owner; summary: string; description: string; attendee: { name?: string; email: string }; sender: string; now: Date; locale: EmailLocale; t: EmailT }): EmailAttachment {
  const { booking, owner, locale, t } = input;
  const ics = bookingInvite({
    method: "CANCEL",
    uid: booking.id,
    sequence: booking.sequence,
    stamp: input.now,
    start: booking.start,
    end: booking.end,
    summary: input.summary,
    location: invitePlace(booking, input.visitor, t, locale),
    description: input.description,
    organizer: { name: t("booking.ics.organizer", { name: senderName(owner.displayName, owner.username) ?? "Linkyo" }), email: input.sender },
    attendee: input.attendee,
  });
  return attachment(ics, "CANCEL", locale);
}

/** The receipt of a declaration (§ 356a (4) BGB): its content and the date and time it arrived, in the language it was made in. */
function withdrawalMail(input: BookingMailInput, locale: EmailLocale, t: EmailT): EmailMessage {
  const { snapshot } = input;
  const declared = readDeclaration(snapshot);
  const visitor = readVisitor(snapshot);
  const to = addressOr(visitor.email, "visitor");
  // Null: nobody can be named from what was typed.
  const owner = recordAt(snapshot, "owner") === null ? null : readOwner(snapshot);
  const contact = recordAt(snapshot, "contact");
  const zone = zoneOr(visitor.zone);
  const contactName = textAt(contact, "name");
  const name = owner !== null ? creatorName(owner, locale) : contactName === null ? null : plain(contactName, locale);
  const booking = declared.outcome === "cancelled" && recordAt(snapshot, "booking") !== null ? readBooking(snapshot) : null;
  const lead = t(`email.booking.lead.${snapshot.unknownCreator === true ? "withdrawalUnknown" : "withdrawal"}`, {
    date: longDay(declared.receivedAt, locale, zone),
    time: clock(declared.receivedAt, locale, zone),
    zone: zoneInside(declared.receivedAt, locale, zone),
  });

  const blocks: EmailBlock[] = [{ kind: "text", text: lead }, ...declarationBlocks(declared, { locale, t, ownHosts: input.ownHosts }), { kind: "text", text: t("email.booking.withdrawal.openCheck") }];
  if (booking !== null) {
    blocks.push({ kind: "text", text: t("email.booking.withdrawal.cancelledNow", { date: longDay(booking.start, locale, zone), time: clock(booking.start, locale, zone) }) });
    if (name !== null) blocks.push({ kind: "text", text: t("email.booking.withdrawal.money", { name }) });
    blocks.push({ kind: "text", text: t("email.booking.calendarCancel") });
  } else if (declared.sure && declared.stays) blocks.push({ kind: "text", text: t("email.booking.withdrawal.stays") });
  if (contact !== null && name !== null) {
    const ways = [contactName === null ? null : plain(contactName, locale), textAt(contact, "phone"), textAt(contact, "email")].filter((part): part is string => part !== null);
    if (ways.length > 0) blocks.push({ kind: "text", text: t("email.booking.contactLegal", { name, contact: ways.join(" · ") }) });
  }
  blocks.push({ kind: "link", label: t("email.booking.privacy"), href: `${input.site.replace(/\/$/, "")}/${locale}/datenschutz#terminbuchung` });

  const mail = renderEmail({
    to,
    subject: t(`email.booking.${owner?.discreet === true ? "subjectDiscreet" : "subject"}.withdrawal`),
    locale,
    tag: TAGS.withdrawal,
    blocks,
    t,
    signature: owner !== null && name !== null ? t("email.booking.signature", { name }) : "Linkyo",
    ...(owner?.discreet === true ? { preheader: lead } : {}),
  });
  return {
    ...mail,
    // An answer reaches the creator only where the booking is theirs beyond doubt.
    ...(owner === null ? { fromName: "Linkyo", headers: HEADERS } : visitorHeaders(declared.sure ? owner : { ...owner, replyTo: null }, t)),
    ...(booking !== null && owner !== null
      ? {
          attachments: [
            withdrawnInvite({
              booking,
              visitor,
              owner,
              summary: `${plain(booking.service, locale)} · ${name ?? "Linkyo"}`,
              description: t("booking.ics.reference", { reference: booking.reference }),
              attendee: { ...(visitor.name === null ? {} : { name: plain(visitor.name, locale) }), email: to },
              sender: input.sender,
              now: input.now,
              locale,
              t,
            }),
          ],
        }
      : {}),
  };
}

/** Tells the creator that somebody withdrew, what became of the appointment and what the law asks of them now. */
function ownerWithdrawalMail(input: BookingMailInput, locale: EmailLocale, t: EmailT): EmailMessage {
  const { snapshot } = input;
  const declared = readDeclaration(snapshot);
  const owner = readOwner(snapshot);
  const visitor = readVisitor(snapshot);
  // Nobody can be named: it comes to Linkyo, to be passed on.
  const unknown = snapshot.unknownCreator === true;
  // Once the account is gone it is the legal notice's address, which may stand in brackets ("<post@example.org>").
  const to = unknown ? COMPANY.email : addressOr(owner.email?.replace(/^.*<([^<>]+)>\s*$/s, "$1") ?? null, "creator");
  const { zone } = owner;
  const visitorName = plain(declared.name, locale);
  const booking = !unknown && declared.outcome === "cancelled" && recordAt(snapshot, "booking") !== null ? readBooking(snapshot) : null;
  // The last day to pay back what was paid (§ 357 (1) BGB): the day of arrival in Germany and 14 more.
  const refund = dateWords(declared.refundBy ?? addDays(dayIn(WITHDRAW_ZONE, declared.receivedAt), BOOKING_LIMITS.withdrawDays), locale);
  const lead = t(`email.booking.lead.${unknown ? "ownerUnknown" : "owner_withdrawal"}`, {
    visitor: visitorName,
    date: longDay(declared.receivedAt, locale, zone),
    time: clock(declared.receivedAt, locale, zone),
    zone: zoneInside(declared.receivedAt, locale, zone),
  });

  const blocks: EmailBlock[] = [{ kind: "text", text: lead }, ...declarationBlocks(declared, { locale, t, ownHosts: input.ownHosts, whole: unknown })];
  const dashboard = `${input.site.replace(/\/$/, "")}/${locale}/app/bookings`;
  if (!unknown) {
    if (declared.sure && declared.reference !== null) blocks.push({ kind: "text", text: t("email.booking.reference", { reference: declared.reference }) });
    const what =
      booking !== null
        ? t("email.booking.withdrawal.ownerCancelled", { date: longDay(booking.start, locale, zone), time: clock(booking.start, locale, zone), refund })
        : declared.outcome === "already" || declared.outcome === "cancelled"
          ? t("email.booking.withdrawal.ownerAlready", { refund })
          : t(`email.booking.withdrawal.${declared.outcome === "recorded" ? "ownerStays" : "ownerUnsure"}`, { visitor: visitorName });
    blocks.push({ kind: "text", text: what }, { kind: "text", text: t("email.booking.withdrawal.ownerNoFee") });
    if (snapshot.last === true) blocks.push({ kind: "text", text: t("email.booking.withdrawal.ownerMore") });
    if (snapshot.dashboard === true) blocks.push({ kind: "button", label: t("email.booking.dashboard"), href: dashboard });
  }

  const mail = renderEmail({
    to,
    subject: t(`email.booking.${owner.discreet ? "subjectDiscreet" : "subject"}.owner_withdrawal`),
    locale,
    tag: TAGS.owner_withdrawal,
    blocks,
    t,
    signature: t("email.booking.signatureOwner"),
    ...(owner.discreet ? { preheader: lead } : {}),
  });
  return {
    ...mail,
    fromName: t("email.booking.fromOwner"),
    // The address that was typed: the way to answer the declaration.
    ...(ADDRESS.test(declared.email) ? { replyTo: declared.email } : {}),
    headers: HEADERS,
    ...(booking === null
      ? {}
      : {
          attachments: [
            withdrawnInvite({
              booking,
              visitor,
              owner,
              summary: `${plain(booking.service, locale)} · ${visitorName}`,
              description: [...(snapshot.dashboard === true ? [dashboard] : []), t("booking.ics.reference", { reference: booking.reference })].join("\n"),
              attendee: { email: to },
              sender: input.sender,
              now: input.now,
              locale,
              t,
            }),
          ],
        }),
  };
}

const STATUSES = new Set(["pending_code", "requested", "confirmed", "cancelled_visitor", "cancelled_owner", "declined", "expired", "completed", "no_show"]);

function linkMail(input: BookingMailInput, locale: EmailLocale, t: EmailT): EmailMessage {
  const { snapshot } = input;
  const owner = readOwner(snapshot);
  const listed = Array.isArray(snapshot.bookings) ? snapshot.bookings.filter((entry): entry is Json => typeof entry === "object" && entry !== null && !Array.isArray(entry)) : [];
  if (listed.length === 0) throw new BookingMailError("booking e-mail: the link row lists no booking");
  const to = addressOr(textAt(listed[0], "email"), "visitor");
  const zone = owner.zone;
  const name = creatorName(owner, locale);
  const blocks: EmailBlock[] = [{ kind: "text", text: t("email.booking.lead.link_resend", { name }) }];
  for (const entry of listed) {
    const id = textAt(entry, "id");
    const start = dateAt(entry, "startsAt");
    const reference = textAt(entry, "reference");
    if (id === null || start === null || reference === null) continue;
    const status = textAt(entry, "status");
    blocks.push({
      kind: "lines",
      lines: [
        t("email.booking.listed", {
          service: plain(textAt(entry, "serviceTitle") ?? "", locale),
          date: shortDay(start, locale, zone),
          start: clock(start, locale, zone),
          status: status !== null && STATUSES.has(status) ? t(`email.booking.status.${status}`) : "",
        }),
        t("email.booking.reference", { reference }),
      ],
    });
    const access = input.manageFor?.(id, numberAt(entry, "tokenVersion") ?? 1);
    if (access !== undefined) {
      blocks.push({ kind: "button", label: t("email.booking.manageOpen"), href: access.link }, { kind: "text", text: t("email.booking.manageCode", { code: access.code }) });
    }
  }
  const first = listed[0];
  if (first !== undefined) blocks.push({ kind: "text", text: t("email.booking.zone", { zone: zoneName(dateAt(first, "startsAt") ?? new Date(0), locale, zone) }) });
  blocks.push({ kind: "text", text: t("email.booking.manageWithout", { address: `${input.site.replace(/\/$/, "")}/${locale}/termin` }) });
  blocks.push(...contactBlocks(owner, name, input.site, locale, t));
  const mail = renderEmail({ to, subject: t("email.booking.subject.link_resend", { name }), locale, tag: TAGS.link_resend, blocks, t, signature: t("email.booking.signature", { name }) });
  return { ...mail, ...visitorHeaders(owner, t) };
}

/** Unicode's first-strong isolate and its end: a value keeps its own direction inside a sentence of the other. */
const FSI = "\u2068";
const PDI = "\u2069";
const ISOLATES = /[\u2068\u2069]/g;
/** Values a mail client may turn into a link (an address, an e-mail at the end): left bare, or the link would swallow PDI. */
const LINKISH = /:\/\/|@[^\s@]+\.[^\s@]+$/;

/**
 * In an Arabic e-mail every value put into a sentence (a phone number, an address, a Latin name, a reference) is set
 * apart with FSI … PDI, so "+49 170 1234567" never reads "1234567 170 49+" (ADR 0110 §18, the arabic-ready rules). Numbers
 * stay numbers for ICU's plurals. The marks never reach a header or the invite: the From name and the attached calendar
 * are cleaned of them.
 */
function isolating(t: EmailT): EmailT {
  const wrapped = ((key: string, values?: Record<string, string | number | Date>) =>
    t(key, values === undefined ? undefined : Object.fromEntries(Object.entries(values).map(([name, value]) => [name, typeof value === "string" && value !== "" && !LINKISH.test(value) ? `${FSI}${value}${PDI}` : value])))) as EmailT;
  wrapped.raw = (key: string) => t.raw(key);
  return wrapped;
}

function withoutIsolates(mail: EmailMessage): EmailMessage {
  const clean = (text: string) => text.replace(ISOLATES, "");
  return {
    ...mail,
    ...(mail.fromName === undefined ? {} : { fromName: clean(mail.fromName) }),
    ...(mail.attachments === undefined ? {} : { attachments: mail.attachments.map((file) => ({ ...file, content: new TextEncoder().encode(clean(new TextDecoder().decode(file.content))) })) }),
  };
}

/** One outbox row as an e-mail. Throws `BookingMailError` when the snapshot cannot make one. */
export function bookingEmail(input: BookingMailInput, t: EmailT): EmailMessage {
  const locale = bookingMailLocale(input);
  return locale === "ar" ? withoutIsolates(compose(input, locale, isolating(t))) : compose(input, locale, t);
}

function compose(input: BookingMailInput, locale: EmailLocale, t: EmailT): EmailMessage {
  const { kind } = input;
  switch (kind) {
    case "code":
      return codeMail(input, locale, t);
    case "notify_email_code":
      return notifyCodeMail(input, locale, t);
    case "calendar_stale":
      return staleMail(input, locale, t);
    case "withdrawal":
      return withdrawalMail(input, locale, t);
    case "owner_withdrawal":
      return ownerWithdrawalMail(input, locale, t);
    case "link_resend":
      return linkMail(input, locale, t);
    case "owner_new":
    case "owner_request":
    case "owner_changed":
    case "owner_cancelled":
      return ownerMail(input, kind, locale, t);
    default:
      return visitorMail(input, kind, locale, t);
  }
}
