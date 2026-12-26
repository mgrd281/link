import { tokens } from "@linkyo/tokens";
import { describe, expect, it } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import type { EmailMessage } from "../types";

import { bookingEmail, type BookingMailKind } from "./booking-mail";
import { bookingsCancelled } from "./bookings-cancelled";
import { cancellationCombined, cancellationConfirmation } from "./cancellation-confirmation";
import { cancellationReceipt } from "./cancellation-receipt";
import { contractDecision, type ContractDecision } from "./contract-decision";
import { orderConfirmation } from "./order-confirmation";
import { proConfirmation } from "./pro-confirmation";
import { proposalDelivered } from "./proposal-delivered";
import { refundIssued } from "./refund-issued";
import { clockTime, deadline, emailTranslator, longDate, renderEmail, SHELL_HEAD_ADDITIONS, shortDate, TIME_ZONE, type EmailLocale, type EmailT } from "./render";
import { reportDecision, reportReceipt } from "./report-notices";
import { revisionReceived } from "./revision-received";
import { statementOfReasons } from "./statement-of-reasons";
import { teamDigest } from "./team-digest";
import { withdrawalReceipt } from "./withdrawal-receipt";

/**
 * Every e-mail template, in every language, with fixed data: the stored snapshot is the whole message (subject, text
 * and HTML). Written before the booking foundations (programme B1) touched the shared shell and the date helpers, so a
 * change to any existing e-mail shows up here as a diff; B1's only one is the shell's head (ADR 0110 §11).
 */

const MESSAGES = { de, en, ar } as const;
const SITE = "https://linkyo.app";
const ordered = new Date("2026-11-23T09:15:00Z");
const due = new Date("2026-11-24T17:00:00Z");
const summer = new Date("2027-07-02T16:30:00Z");

type Template = (locale: EmailLocale, t: EmailT) => EmailMessage;

/** The creator's calendar that cannot be read, as `booking_calendar_failed()` queues it. */
const calendarStale =
  (busyStale: "open" | "closed", discreet: boolean, label: string): Template =>
  (locale, t) =>
    bookingEmail(
      {
        kind: "calendar_stale",
        recipient: "owner",
        snapshot: {
          kind: "calendar_stale",
          recipient: "owner",
          owner: { displayName: "Mila", email: "mila@example.com", locale, timeZone: "Europe/Berlin", discreet },
          calendar: { id: "44444444-5555-4666-8777-888888888888", label, host: "calendar.google.com", lastOkAt: ordered.toISOString(), since: ordered.toISOString(), known: true },
          busyStale,
        },
        site: SITE,
        sender: "termine@mail.linkyo.app",
        ownHosts: ["linkyo.app"],
        now: ordered,
      },
      t,
    );

const APPOINTMENT = {
  id: "0f0e0d0c-0b0a-4908-8706-050403020100", reference: "LY-7K2M9Q", status: "confirmed", sequence: 0, startsAt: due.toISOString(), endsAt: new Date(due.getTime() + 3_600_000).toISOString(),
  minutes: 60, serviceTitle: "Farbberatung", priceMode: "fixed", priceCents: 6900, currency: "EUR", placeKind: "studio", placeLabel: "Studio", placeDetail: "Lange Reihe 5, 20099 Hamburg", source: "visitor",
};
const TRADER = { name: "Mila Sol", address: "Lange Reihe 5\n20099 Hamburg", phone: "+49 40 1234567", email: "hallo@mila.example" };

/** A paid appointment's e-mail, or one about its withdrawal, as `booking_snapshot` and `booking_withdraw` queue it (its invite is checked in the booking tests). */
const paidBooking =
  (kind: BookingMailKind, extra: (locale: EmailLocale) => Record<string, unknown>): Template =>
  (locale, t) => {
    const { attachments: _invite, ...mail } = bookingEmail(
      {
        kind,
        recipient: kind.startsWith("owner_") ? "owner" : "visitor",
        snapshot: {
          kind,
          locale,
          booking: APPOINTMENT,
          visitor: { name: "Ana Lima", email: "ana@example.com", locale, timeZone: "Europe/Berlin" },
          owner: { username: "mila", displayName: "Mila", email: "konto@example.com", locale, timeZone: "Europe/Berlin", discreet: false, policy: "", paymentNote: "", cancelUntilMinutes: 1440, legal: TRADER },
          ...extra(locale),
        },
        ...(kind === "withdrawal" || kind.startsWith("owner_") ? {} : { manage: { link: `${SITE}/${locale}/termin#tok.en`, code: "ABCD2345EF" } }),
        site: SITE,
        sender: "termine@mail.linkyo.app",
        ownHosts: ["linkyo.app"],
        now: ordered,
      },
      t,
    );
    return mail;
  };
const agreed = (withdrawal: "standard" | "leisure" | "urgent") => () => ({
  agreement: {
    username: "mila", description: "Typ und Farben, mit Mappe zum Mitnehmen.", withdrawal, priceCents: 6900, currency: "EUR", trader: TRADER, terms: { policy: "Absage bis 24 h vorher kostenlos.", paymentNote: "Bar im Studio", cancelUntilMinutes: 1440 },
    earlyText: withdrawal === "standard" ? "Ich verlange ausdrücklich, dass Mila am Termin beginnt." : null, earlyAt: withdrawal === "standard" ? ordered.toISOString() : null,
    contractAt: ordered.toISOString(), withdrawUntil: withdrawal === "standard" ? "2026-12-07T23:00:00.000Z" : null, withdrawnAt: null,
  },
});
const declared = (sure: boolean, outcome: "cancelled" | "already" | "recorded" | null, extra: Record<string, unknown> = {}) => (locale: EmailLocale) => ({
  dashboard: extra.unknownCreator !== true,
  contact: extra.unknownCreator === true ? null : TRADER,
  withdrawal: { id: "77777777-2222-4333-8444-555555555555", receivedAt: ordered.toISOString(), name: "Ana Lima", contract: "Farbberatung am Dienstag", creator: null, email: "ana@example.com", locale, named: true, sure, outcome, stays: outcome === "recorded", reference: "LY-7K2M9Q", refundBy: "2026-12-07" },
  ...(sure ? {} : { booking: undefined }),
  ...extra,
});

const DECISIONS: Record<string, ContractDecision> = {
  withdrawalAccepted: { kind: "withdrawalAccepted", contract: "LNK-2026-000123", amountCents: 2499 },
  withdrawalRejected: { kind: "withdrawalRejected", contract: "LNK-2026-000123", note: "Die Frist war schon vorbei." },
  cancellationEnded: { kind: "cancellationEnded", endedAt: due },
  cancellationRejected: { kind: "cancellationRejected", note: "Kein wichtiger Grund genannt." },
  resumed: { kind: "resumed", nextChargeAt: summer },
};

const TEMPLATES: Record<string, Template> = {
  "order-confirmation (start, early start, test mode)": (locale, t) =>
    orderConfirmation(
      {
        to: "mila@example.com",
        name: "Mila",
        locale,
        number: "LNK-2026-000123",
        package: "start",
        amountCents: 2499,
        vatMode: "standard19",
        orderedAt: ordered,
        dueAt: due,
        startAfter: ordered,
        earlyStart: true,
        earlyStartText: "Bitte fangt sofort an.",
        orderId: "11111111-2222-3333-4444-555555555555",
        site: SITE,
        testMode: true,
      },
      t,
    ),
  "order-confirmation (premium, after the withdrawal period)": (locale, t) =>
    orderConfirmation(
      {
        to: "mila@example.com",
        name: null,
        locale,
        number: "LNK-2026-000124",
        package: "premium",
        amountCents: 7999,
        vatMode: "kleinunternehmer",
        orderedAt: ordered,
        dueAt: summer,
        startAfter: new Date("2026-12-08T23:00:00Z"),
        earlyStart: false,
        orderId: "11111111-2222-3333-4444-555555555556",
        site: SITE,
      },
      t,
    ),
  "pro-confirmation": (locale, t) =>
    proConfirmation({ to: "mila@example.com", name: "Mila", locale, amountCents: 499, vatMode: "standard19", orderedAt: ordered, nextChargeAt: summer, site: SITE, testMode: true }, t),
  "withdrawal-receipt": (locale, t) =>
    withdrawalReceipt({ to: "mila@example.com", locale, name: "Mila Muster", contract: "LNK-2026-000123", email: "mila@example.com", receivedAt: ordered }, t),
  "cancellation-receipt (ordinary)": (locale, t) =>
    cancellationReceipt({ to: "mila@example.com", locale, kind: "ordinary", wantedDate: "2027-01-31", name: "Mila Muster", accountEmail: "mila@example.com", receivedAt: ordered }, t),
  "cancellation-receipt (extraordinary)": (locale, t) =>
    cancellationReceipt({ to: "mila@example.com", locale, kind: "extraordinary", wantedDate: null, name: "Mila Muster", accountEmail: "mila@example.com", receivedAt: summer }, t),
  "cancellation-confirmation": (locale, t) => cancellationConfirmation({ to: "mila@example.com", locale, name: "Mila", receivedAt: ordered, endsAt: due }, t),
  "cancellation-confirmation (under review)": (locale, t) => cancellationConfirmation({ to: "mila@example.com", locale, name: null, receivedAt: ordered, endsAt: null }, t),
  "cancellation-combined": (locale, t) =>
    cancellationCombined(
      { to: "mila@example.com", locale, kind: "ordinary", wantedDate: null, name: "Mila Muster", accountEmail: "mila@example.com", receivedAt: ordered },
      { endsAt: summer },
      t,
    ),
  ...Object.fromEntries(
    Object.entries(DECISIONS).map(([kind, decision]) => [
      `contract-decision (${kind})`,
      (locale: EmailLocale, t: EmailT) => contractDecision({ to: "mila@example.com", locale, name: "Mila", receivedAt: ordered, decision, site: SITE, testMode: kind === "resumed" }, t),
    ]),
  ),
  "proposal-delivered (rounds left)": (locale, t) =>
    proposalDelivered(
      { to: "mila@example.com", locale, name: "Mila", number: "LNK-2026-000123", aiAssisted: true, hasKit: true, revisionsLeft: 2, reviseUntil: summer, now: ordered, proposalId: "22222222-3333-4444-5555-666666666666", site: SITE },
      t,
    ),
  "proposal-delivered (expired)": (locale, t) =>
    proposalDelivered(
      { to: "mila@example.com", locale, name: null, number: "LNK-2026-000123", aiAssisted: false, hasKit: false, revisionsLeft: 1, reviseUntil: ordered, now: summer, proposalId: "22222222-3333-4444-5555-666666666666", site: SITE },
      t,
    ),
  "revision-received": (locale, t) => revisionReceived({ to: "mila@example.com", locale, name: "Mila", number: "LNK-2026-000123", dueAt: due }, t),
  "refund-issued": (locale, t) => refundIssued({ to: "mila@example.com", locale, name: "Mila", number: "LNK-2026-000123", amountCents: 2499, testMode: true }, t),
  "report-receipt": (locale, t) =>
    reportReceipt({ to: "rita@example.com", locale, name: "Rita", page: "linkyo.app/mila", id: "33333333-4444-5555-6666-777777777777", receivedAt: summer }, t),
  "report-decision (dismiss)": (locale, t) =>
    reportDecision(
      {
        to: "rita@example.com",
        locale,
        name: null,
        page: "linkyo.app/mila",
        id: "33333333-4444-5555-6666-777777777777",
        receivedAt: summer,
        decision: "dismiss",
        reason: "Kein Verstoß.",
        contact: "hallo@linkyo.app",
      },
      t,
    ),
  "report-decision (unpublish)": (locale, t) =>
    reportDecision(
      { to: "rita@example.com", locale, name: "Rita", page: "linkyo.app/mila", id: "33333333-4444-5555-6666-777777777777", receivedAt: summer, decision: "unpublish", contact: "hallo@linkyo.app" },
      t,
    ),
  "statement-of-reasons (hide_block after a report)": (locale, t) =>
    statementOfReasons(
      {
        to: "mila@example.com",
        locale,
        page: "linkyo.app/mila",
        action: "hide_block",
        blockLabel: "Mein Shop",
        ground: "terms",
        reason: "Der Link führt zu einer Seite, die Zugangsdaten abfragt.",
        decidedAt: summer,
        reportedAt: ordered,
        site: SITE,
        contact: "hallo@linkyo.app",
      },
      t,
    ),
  "statement-of-reasons (media kit, own finding)": (locale, t) =>
    statementOfReasons(
      { to: "mila@example.com", locale, page: "linkyo.app/mila", action: "hide_block", target: "mediaKit", ground: "illegal", reason: "Fremde Fotos ohne Rechte.", decidedAt: summer, site: SITE, contact: "hallo@linkyo.app" },
      t,
    ),
  "statement-of-reasons (bookings, own finding)": (locale, t) =>
    statementOfReasons(
      { to: "mila@example.com", locale, page: "linkyo.app/mila", action: "hide_block", target: "bookings", ground: "terms", reason: "Termine ohne das genannte Studio.", decidedAt: summer, site: SITE, contact: "hallo@linkyo.app" },
      t,
    ),
  "statement-of-reasons (suspend)": (locale, t) =>
    statementOfReasons({ to: "mila@example.com", locale, page: "linkyo.app/mila", action: "suspend", ground: "illegal", reason: "Wiederholte Verstöße.", decidedAt: due, site: SITE, contact: "hallo@linkyo.app" }, t),
  "bookings-cancelled (three bookings, the terms)": (locale, t) =>
    bookingsCancelled(
      { to: "mila@example.com", locale, page: "linkyo.app/mila", count: 3, cancelledAt: summer, decidedAt: due, ground: "terms", reason: "Verkauft Termine, die es nicht gibt.", site: SITE, contact: "hallo@linkyo.app" },
      t,
    ),
  "bookings-cancelled (one booking, the law)": (locale, t) =>
    bookingsCancelled(
      { to: "mila@example.com", locale, page: "linkyo.app/mila", count: 1, cancelledAt: summer, decidedAt: due, ground: "illegal", reason: "Behandlungen ohne die nötige Erlaubnis.", site: SITE, contact: "hallo@linkyo.app" },
      t,
    ),
  "booking-calendar-stale (times stay open)": calendarStale("open", false, "Privat"),
  "booking-calendar-stale (no times, discreet, an Arabic name)": calendarStale("closed", true, "تقويمي"),
  "booking-confirmation (paid, 14 days to withdraw)": paidBooking("confirmation", agreed("standard")),
  "booking-confirmation (paid, a leisure offer)": paidBooking("confirmation", agreed("leisure")),
  "booking-confirmation (paid, an urgent repair)": paidBooking("confirmation", agreed("urgent")),
  "booking-reminder (paid)": paidBooking("reminder", agreed("standard")),
  "booking-withdrawal (cancelled)": paidBooking("withdrawal", declared(true, "cancelled")),
  "booking-withdrawal (still stands)": paidBooking("withdrawal", declared(true, "recorded")),
  "booking-withdrawal (nobody can be named)": paidBooking("withdrawal", declared(false, null, { owner: null, unknownCreator: true })),
  "booking-owner-withdrawal (cancelled)": paidBooking("owner_withdrawal", declared(true, "cancelled")),
  "booking-owner-withdrawal (was over already)": paidBooking("owner_withdrawal", declared(true, "already")),
  "booking-owner-withdrawal (still stands)": paidBooking("owner_withdrawal", declared(true, "recorded")),
  "booking-owner-withdrawal (no sure match, the last of the day)": paidBooking("owner_withdrawal", declared(false, null, { last: true })),
  "team-digest": (locale, t) => teamDigest({ to: "team@example.com", locale, open: 3, overdue: 1, oldest: ordered, site: SITE }, t),
};

describe("every e-mail template (snapshot)", () => {
  for (const [name, template] of Object.entries(TEMPLATES)) {
    for (const locale of ["de", "en", "ar"] as const) {
      it(`${name} · ${locale}`, () => {
        expect(template(locale, emailTranslator(locale, MESSAGES[locale]))).toMatchSnapshot();
      });
    }
  }
});

/**
 * MAIL-2 (plan B5 item 8): Gmail drops the <html> element's lang and dir, so every template sets them on the body's
 * first wrapper too: right to left in Arabic, left to right in German and English. The booking templates are checked
 * the same way in booking-mail.test.ts.
 */
describe("every e-mail template keeps its direction where Gmail reads it (MAIL-2)", () => {
  for (const [name, template] of Object.entries(TEMPLATES)) {
    for (const locale of ["de", "en", "ar"] as const) {
      it(`${name} · ${locale}`, () => {
        const { html } = template(locale, emailTranslator(locale, MESSAGES[locale]));
        const dir = locale === "ar" ? "rtl" : "ltr";
        expect(html).toContain(`<html lang="${locale}" dir="${dir}">`);
        const body = html.slice(html.indexOf("<body"));
        const wrapper = /<body[^>]*>\s*<div([^>]*)>/.exec(body)?.[1] ?? "";
        expect(wrapper).toContain(`lang="${locale}"`);
        expect(wrapper).toContain(`dir="${dir}"`);
      });
    }
  }
});

describe("the date helpers take a time zone (ADR 0110 §11)", () => {
  const at = new Date("2027-03-28T00:30:00Z"); // 01:30 in Berlin, 06:00 in Kolkata, 21:30 the day before in São Paulo

  it("default to Berlin, so every existing e-mail reads as before", () => {
    expect(TIME_ZONE).toBe("Europe/Berlin");
    for (const locale of ["de", "en", "ar"] as const) {
      expect(longDate(at, locale)).toBe(longDate(at, locale, "Europe/Berlin"));
      expect(shortDate(at, locale)).toBe(shortDate(at, locale, "Europe/Berlin"));
      expect(clockTime(at, locale)).toBe(clockTime(at, locale, "Europe/Berlin"));
      expect(deadline(at, locale)).toBe(deadline(at, locale, "Europe/Berlin"));
    }
    expect(clockTime(at, "de")).toBe("01:30");
  });

  it("show the given zone's day and clock", () => {
    expect(clockTime(at, "de", "Asia/Kolkata")).toBe("06:00");
    expect(shortDate(at, "de", "America/Sao_Paulo")).toBe("27.03.2027");
    expect(longDate(at, "de", "America/Sao_Paulo")).toBe("Samstag, 27. März 2027");
    expect(deadline(at, "de", "Asia/Kolkata")).toBe("Sonntag, 28. März, 06:00 Uhr");
    expect(clockTime(at, "ar", "Asia/Kolkata")).toBe("06:00");
  });
});

describe("the shell's head (ADR 0110 §11, dark mail clients)", () => {
  const mail = renderEmail({ to: "a@example.com", subject: "Betreff", locale: "de", tag: "report-digest", blocks: [{ kind: "text", text: "Hallo" }], t: emailTranslator("de", de) });

  it("names both colour schemes and carries the dark block, once each, inside the head", () => {
    const head = mail.html.slice(mail.html.indexOf("<head>"), mail.html.indexOf("</head>"));
    expect(SHELL_HEAD_ADDITIONS.colorScheme).toBe('<meta name="color-scheme" content="light dark">');
    expect(SHELL_HEAD_ADDITIONS.supportedColorSchemes).toBe('<meta name="supported-color-schemes" content="light dark">');
    for (const addition of Object.values(SHELL_HEAD_ADDITIONS)) {
      expect(head.split(addition)).toHaveLength(2);
      expect(mail.html.split(addition)).toHaveLength(2);
    }
    expect(SHELL_HEAD_ADDITIONS.darkBlock).toMatch(/^<style>@media \(prefers-color-scheme: dark\)\{.*\}<\/style>$/);
    expect(mail.text).not.toContain("color-scheme");
  });

  /** WCAG relative luminance of a #RRGGBB colour. */
  const luminance = (hex: string) => {
    const channel = (at: number) => {
      const value = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
      return value <= 0.039_28 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  };
  const contrast = (a: string, b: string) => {
    const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
    return (light + 0.05) / (dark + 0.05);
  };

  it("takes its colours from the tokens, and every text pair holds 4.5:1", () => {
    const { color } = tokens;
    const block = SHELL_HEAD_ADDITIONS.darkBlock;
    for (const value of [color.night["0"], color.paper, color.gray["300"], color.night["400"], color.teal["950"]]) expect(block).toContain(value);
    expect(block.match(/#[0-9A-F]{6}\b/gi)?.every((hex) => /^#[0-9A-F]{6}$/i.test(hex))).toBe(true);
    expect(contrast(color.paper, color.night["0"])).toBeGreaterThanOrEqual(4.5); // text on the page
    expect(contrast(color.gray["300"], color.night["0"])).toBeGreaterThanOrEqual(4.5); // small print, footer
    expect(contrast(color.paper, color.teal["950"])).toBeGreaterThanOrEqual(4.5); // the note
    expect(contrast(color.white, color.teal["700"])).toBeGreaterThanOrEqual(4.5); // the button, unchanged in both
    expect(block).toContain(color.teal["350"]);
    expect(contrast(color.teal["700"], color.white)).toBeGreaterThanOrEqual(4.5); // a link on the light page
    expect(contrast(color.teal["350"], color.night["0"])).toBeGreaterThanOrEqual(4.5); // a link on the dark page
  });
});

