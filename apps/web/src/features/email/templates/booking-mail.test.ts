import { describe, expect, it } from "vitest";

import { parseCalendar, type IcsComponent } from "@/lib/ics";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { BOOKING_MAIL_KINDS, BookingMailError, bookingEmail, bookingMailLocale, type BookingMailInput, type BookingMailKind } from "./booking-mail";
import { CALENDAR_HOSTS, senderName } from "./booking-parts";
import { emailTranslator, type EmailLocale } from "./render";

/**
 * The booking e-mails (ADR 0110 §10, §11, §13, §17; plan B5 items 4 and 8): every kind in de, en and ar from a
 * snapshot shaped as `booking_snapshot` writes it, the invites parsed back, the link allowlist, the phishing rules.
 */

const MESSAGES = { de, en, ar } as const;
const SITE = "https://linkyo.app";
const SENDER = "termine@mail.linkyo.app";
const NOW = new Date("2027-03-01T08:00:00Z");
const ID = "0f0e0d0c-0b0a-4908-8706-050403020100";
const MANAGE = { link: `${SITE}/de/termin#tok.en`, code: "ABCD2345EF" };
const t = (locale: EmailLocale) => emailTranslator(locale, MESSAGES[locale]);

function snapshot(kind: BookingMailKind, recipient: "visitor" | "owner", locale: EmailLocale, extra: Record<string, unknown> = {}, owner: Record<string, unknown> = {}, booking: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    kind,
    recipient,
    booking: {
      id: ID,
      reference: "LY-7K2M9Q",
      status: "confirmed",
      sequence: 0,
      tokenVersion: 1,
      startsAt: "2027-03-10T09:00:00+00:00",
      endsAt: "2027-03-10T10:00:00+00:00",
      minutes: 60,
      serviceTitle: "Klassische Massage",
      priceMode: "fixed",
      priceCents: 6900,
      currency: "EUR",
      placeKind: "studio",
      placeLabel: "Studio Neustadt",
      placeDetail: "Lange Reihe 5, 20099 Hamburg",
      expiresAt: "2027-03-01T08:10:00+00:00",
      source: "visitor",
      ...booking,
    },
    visitor: { name: "Ana Lima", email: "ana@example.com", phone: "+49 170 1234567", address: null, note: "Bitte ruhig", locale, timeZone: "Europe/Berlin" },
    owner: {
      username: "chili",
      displayName: "Chili Massagen",
      email: "chili@example.com",
      locale,
      timeZone: "Europe/Berlin",
      discreet: false,
      replyTo: null,
      policy: "Absage bis 24 h vorher kostenlos.",
      paymentNote: "Bar oder Karte im Studio",
      cancelUntilMinutes: 1440,
      legal: { name: "Chili Rossi", address: "Lange Reihe 5, 20099 Hamburg", email: "hallo@chili.example" },
      ...owner,
    },
    ...extra,
  };
}

const EXTRAS: Partial<Record<BookingMailKind, Record<string, unknown>>> = {
  code: { code: "123456" },
  declined: { reason: "owner", message: "Leider ausgebucht." },
  cancelled: { reason: "owner", message: "Ich bin krank." },
  reminder: { reminderMinutes: 1440 },
};

/** The snapshot `booking_calendar_failed()` queues: no booking, the calendar by name and server, never its address. */
function staleSnapshot(locale: EmailLocale, extra: { owner?: Record<string, unknown>; calendar?: Record<string, unknown>; busyStale?: string } = {}): Record<string, unknown> {
  return {
    kind: "calendar_stale",
    recipient: "owner",
    owner: { displayName: "Chili Massagen", email: "chili@example.com", locale, timeZone: "Europe/Berlin", discreet: false, ...extra.owner },
    calendar: { id: "11111111-2222-4333-8444-555555555555", label: "Privat", host: "calendar.google.com", lastOkAt: "2027-03-01T00:30:00+00:00", since: "2027-03-01T00:30:00+00:00", known: true, ...extra.calendar },
    busyStale: extra.busyStale ?? "open",
  };
}

function inputFor(kind: BookingMailKind, locale: EmailLocale): BookingMailInput {
  const owner = kind.startsWith("owner_") || kind === "notify_email_code";
  if (kind === "withdrawal" || kind === "owner_withdrawal") {
    const base = snapshot(kind, owner ? "owner" : "visitor", locale, undefined, {}, { status: "cancelled_visitor", sequence: 1 });
    const withdrawal = { id: "77777777-2222-4333-8444-555555555555", receivedAt: "2027-03-01T07:59:00+00:00", name: "Ana Lima", contract: "LY-7K2M9Q", creator: null, email: "ana@example.com", locale, named: true, sure: true, outcome: "cancelled", stays: false };
    return {
      kind,
      recipient: owner ? "owner" : "visitor",
      snapshot: owner
        ? { ...base, locale, dashboard: true, withdrawal: { ...withdrawal, reference: "LY-7K2M9Q", refundBy: "2027-03-15" } }
        : { ...base, locale, withdrawal, contact: { name: "Chili Rossi", email: "hallo@chili.example", phone: "+49 40 1234567" } },
      site: SITE,
      sender: SENDER,
      ownHosts: ["linkyo.app"],
      now: NOW,
    };
  }
  if (kind === "calendar_stale") return { kind, recipient: "owner", snapshot: staleSnapshot(locale), site: SITE, sender: SENDER, ownHosts: ["linkyo.app"], now: NOW };
  if (kind === "notify_email_code") {
    return { kind, recipient: "owner", snapshot: { kind, recipient: "owner", email: "notify@chili.example", code: "654321", locale, expiresAt: "2027-03-01T08:10:00+00:00" }, site: SITE, sender: SENDER, ownHosts: ["linkyo.app"], now: NOW };
  }
  if (kind === "link_resend") {
    const base = snapshot(kind, "visitor", locale);
    return {
      kind,
      recipient: "visitor",
      snapshot: { kind, recipient: "visitor", locale, owner: base.owner, bookings: [{ id: ID, reference: "LY-7K2M9Q", tokenVersion: 2, status: "confirmed", startsAt: "2027-03-10T09:00:00+00:00", endsAt: "2027-03-10T10:00:00+00:00", serviceTitle: "Klassische Massage", email: "ana@example.com" }] },
      manageFor: (id, version) => ({ link: `${SITE}/${locale}/termin#${id}.${String(version)}`, code: "ZZZZ2345EF" }),
      site: SITE,
      sender: SENDER,
      ownHosts: ["linkyo.app"],
      now: NOW,
    };
  }
  return { kind, recipient: owner ? "owner" : "visitor", snapshot: snapshot(kind, owner ? "owner" : "visitor", locale, EXTRAS[kind]), ...(owner || kind === "code" ? {} : { manage: MANAGE }), site: SITE, sender: SENDER, ownHosts: ["linkyo.app"], now: NOW };
}

/** The part of the privacy policy about bookings, on the page's own address in the e-mail's language. */
const privacy = (locale: EmailLocale) => `${SITE}/${locale}/datenschutz#terminbuchung`;
const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((match) => (match[1] ?? "").replaceAll("&amp;", "&"));
const vevent = (calendar: IcsComponent) => calendar.components.find((component) => component.name === "VEVENT");
const prop = (component: IcsComponent | undefined, name: string) => component?.properties.find((property) => property.name === name);
const decode = (content: Uint8Array) => new TextDecoder().decode(content);

describe("every booking e-mail kind in de, en and ar", () => {
  for (const kind of BOOKING_MAIL_KINDS) {
    for (const locale of ["de", "en", "ar"] as const) {
      it(`${kind} · ${locale}`, () => {
        const input = inputFor(kind, locale);
        const mail = bookingEmail(input, t(locale));
        expect(mail.locale).toBe(locale);
        expect(mail.tag).toMatch(/^booking-/);
        expect(mail.subject.length).toBeGreaterThan(3);
        expect(mail.headers).toEqual({ "Auto-Submitted": "auto-generated" });
        // MAIL-2: lang and dir on <html> and on the body's first wrapper.
        const dir = locale === "ar" ? "rtl" : "ltr";
        expect(mail.html).toContain(`<html lang="${locale}" dir="${dir}">`);
        expect(mail.html).toMatch(new RegExp(`<body[^>]*>\\n<div lang="${locale}" dir="${dir}"`));
        // Dark clients (DG3), no remote content, no underline, no .ics link, links only where allowed.
        expect(mail.html).toContain('<meta name="color-scheme" content="light dark">');
        expect(mail.html).not.toMatch(/<img|<link |src=|url\(|underline/i);
        expect(mail.text + mail.html).not.toMatch(/\.ics\b(?!")/);
        for (const href of hrefs(mail.html)) {
          const url = new URL(href);
          const allowed = href === MANAGE.link || (input.recipient === "visitor" && href === privacy(locale)) || href.startsWith(`${SITE}/${locale}/termin#`) || href === `${SITE}/${locale}/app/bookings?booking=${ID}` || (kind === "owner_withdrawal" && href === `${SITE}/${locale}/app/bookings`) || href === `${SITE}/${locale}/app/bookings/options#kalender` || (CALENDAR_HOSTS as readonly string[]).includes(url.hostname);
          expect(allowed, href).toBe(true);
        }
        // The subject is the same whenever the row is rendered (MAIL-1 searches TEM by it).
        expect(bookingEmail({ ...input, now: new Date("2030-01-01T00:00:00Z") }, t(locale)).subject).toBe(mail.subject);
        expect(bookingEmail({ ...input, now: new Date("2030-01-01T00:00:00Z") }, t(locale)).text).toBe(mail.text);
        // No key left unresolved.
        expect(mail.text).not.toMatch(/email\.booking\.|booking\.ics\./);
      });
    }
  }
});

describe("visitor e-mails", () => {
  it("carry the reference, the manage link and code, the zone, §17's notice and the From name", () => {
    const mail = bookingEmail(inputFor("confirmation", "de"), t("de"));
    expect(mail.to).toBe("ana@example.com");
    expect(mail.fromName).toBe("Chili Massagen über Linkyo");
    expect(mail.replyTo).toBeUndefined();
    expect(mail.subject).toBe("Termin bestätigt: Klassische Massage, Mi., 10. März");
    expect(mail.text).toContain("Buchungsnummer: LY-7K2M9Q");
    expect(mail.text).toContain(`Termin ändern oder absagen: ${MANAGE.link}`);
    expect(mail.text).toContain("Code zum Verwalten: ABCD2345EF");
    expect(mail.text).toContain("Wann: Mittwoch, 10. März 2027, 10:00–11:00");
    expect(mail.text).toContain("Zeitzone: Mitteleuropäische Zeit (UTC+1)");
    expect(mail.text).toMatch(/Preis: 69\s€/);
    expect(mail.text).toContain("Ändern oder absagen kannst du bis 1 Tag vor Beginn.");
    expect(mail.text).toContain("Kontakt zu Chili Massagen: Chili Rossi · Lange Reihe 5, 20099 Hamburg · hallo@chili.example");
    expect(mail.text).toContain("Deine Angaben gehen an Chili Massagen, Lange Reihe 5, 20099 Hamburg, um diesen Termin zu vereinbaren.");
  });

  it("set the Reply-To only from the verified, switched-on address and then do not name the legal contact", () => {
    const input = inputFor("confirmation", "de");
    const mail = bookingEmail({ ...input, snapshot: snapshot("confirmation", "visitor", "de", {}, { replyTo: "post@chili.example" }) }, t("de"));
    expect(mail.replyTo).toBe("post@chili.example");
    expect(mail.text).not.toContain("Kontakt zu");
  });

  it("print the visitor's zone and name it", () => {
    const mail = bookingEmail({ ...inputFor("reminder", "en"), snapshot: { ...snapshot("reminder", "visitor", "en", EXTRAS.reminder), visitor: { name: "Ana", email: "ana@example.com", locale: "en", timeZone: "America/New_York" } } }, t("en"));
    expect(mail.text).toContain("When: Wednesday, March 10, 2027, 04:00–05:00");
    expect(mail.text).toContain("Duration: 1 hour");
    expect(mail.text).toMatch(/Time zone: Eastern (Standard )?Time \(UTC−5\)/);
  });

  it("replace every URL in a creator's text with [Link entfernt] (EG9)", () => {
    const owner = { policy: "Mehr unter https://evil.example/login", displayName: "Mila www.phish.example" };
    const booking = { serviceTitle: "Massage evil.example" };
    const mail = bookingEmail({ ...inputFor("cancelled", "de"), snapshot: snapshot("cancelled", "visitor", "de", { reason: "owner", message: "Siehe bit.ly/abc" }, owner, booking) }, t("de"));
    expect(mail.text + mail.html).not.toMatch(/evil\.example|phish\.example|bit\.ly/);
    expect(mail.text).toContain("[Link entfernt]");
    const confirmation = bookingEmail({ ...inputFor("confirmation", "de"), snapshot: snapshot("confirmation", "visitor", "de", {}, owner, booking) }, t("de"));
    expect(confirmation.text).toContain("Mehr unter [Link entfernt]");
  });

  it("fall back to the username when the From name pretends to be Linkyo's staff (EG9)", () => {
    for (const displayName of ["Linkyo Support", "Team Sicherheit", "ADMIN", "الدعم الفني", 'Mila <evil@x.example>"']) {
      const mail = bookingEmail({ ...inputFor("confirmation", "de"), snapshot: snapshot("confirmation", "visitor", "de", {}, { displayName }) }, t("de"));
      expect(mail.fromName, displayName).toBe("chili über Linkyo");
    }
    expect(senderName("Mila\r\nBcc: x", "mila")).toBe("MilaBcc: x");
    expect(senderName("A".repeat(60), "a")).toHaveLength(40);
    expect(senderName("Support", "admin")).toBeNull();
    const fallback = bookingEmail({ ...inputFor("confirmation", "en"), snapshot: snapshot("confirmation", "visitor", "en", {}, { displayName: "Support", username: "admin.team" }) }, t("en"));
    expect(fallback.fromName).toBe("Linkyo");
  });

  it("keep the service out of a discreet subject and first line", () => {
    for (const kind of ["confirmation", "request_received", "updated", "cancelled", "declined", "reminder", "owner_new", "owner_request", "owner_changed", "owner_cancelled"] as const) {
      const base = inputFor(kind, "de");
      const mail = bookingEmail({ ...base, snapshot: { ...base.snapshot, owner: { ...(base.snapshot.owner as object), discreet: true } } }, t("de"));
      expect(mail.subject, kind).not.toContain("Massage");
      expect(mail.text.split("\n")[0], kind).not.toContain("Klassische");
      expect(mail.subject, kind).toContain("10. März");
    }
  });

  it("print a checked video link as its host, and the creator's promise when there is none", () => {
    const video = bookingEmail({ ...inputFor("confirmation", "de"), snapshot: snapshot("confirmation", "visitor", "de", {}, {}, { placeKind: "video", placeLabel: "Video", placeDetail: "https://meet.example.com/abc-defg" }) }, t("de"));
    expect(video.html).toContain('Videolink: <a href="https://meet.example.com/abc-defg" style="color:');
    expect(video.html).toMatch(/>meet\.example\.com<\/a>/);
    for (const placeDetail of [null, "http://meet.example.com/x", "https://linkyo.app/x", "https://1.2.3.4/x"]) {
      const mail = bookingEmail({ ...inputFor("confirmation", "de"), snapshot: snapshot("confirmation", "visitor", "de", {}, {}, { placeKind: "video", placeLabel: "Video", placeDetail }) }, t("de"));
      expect(mail.text, String(placeDetail)).toContain("Chili Massagen schickt dir den Link.");
      expect(mail.html).not.toContain("1.2.3.4");
    }
  });

  it("send the code without a manage link", () => {
    const mail = bookingEmail(inputFor("code", "de"), t("de"));
    expect(mail.text).toContain("123456");
    expect(mail.text).not.toContain("termin#");
    expect(mail.attachments).toBeUndefined();
    expect(() => bookingEmail({ ...inputFor("code", "de"), snapshot: snapshot("code", "visitor", "de") }, t("de"))).toThrow(BookingMailError);
  });

  it("list each booking with its own link and code in the link e-mail", () => {
    const mail = bookingEmail(inputFor("link_resend", "ar"), t("ar"));
    expect(mail.to).toBe("ana@example.com");
    expect(hrefs(mail.html)).toEqual([`${SITE}/ar/termin#${ID}.2`, privacy("ar")]);
    expect(mail.text).toContain("ZZZZ2345EF");
  });

  it("lead to the privacy policy's part about bookings, once, right after the notice, and nowhere else does an e-mail", () => {
    const words = { de: "Datenschutz bei der Terminbuchung", en: "Privacy when booking (in German)", ar: "حماية البيانات عند الحجز (بالألمانية)" };
    for (const kind of BOOKING_MAIL_KINDS) {
      for (const locale of ["de", "en", "ar"] as const) {
        const input = inputFor(kind, locale);
        // With a slash at the end of the site's address too: never "//de/datenschutz".
        for (const site of [SITE, `${SITE}/`]) {
          const mail = bookingEmail({ ...input, site }, t(locale));
          const links = hrefs(mail.html).filter((href) => href.includes("datenschutz"));
          if (input.recipient === "owner") {
            expect(links, `${kind} ${locale}`).toEqual([]);
            expect(mail.text, `${kind} ${locale}`).not.toContain("datenschutz");
            continue;
          }
          expect(links, `${kind} ${locale}`).toEqual([privacy(locale)]);
          expect(mail.text, `${kind} ${locale}`).toContain(`${words[locale]} (${privacy(locale)})`);
          // The way there says nothing about who follows it.
          expect(new URL(links[0] ?? "").search).toBe("");
          const said = mail.text.replace(/[\u2068\u2069]/g, "");
          const [notice = ""] = MESSAGES[locale].email.booking.noticeAddress.split("{name}");
          // The receipt of a withdrawal arranges no appointment: it has the link alone.
          if (kind === "withdrawal") continue;
          expect(said.indexOf(notice), `${kind} ${locale}`).toBeGreaterThan(-1);
          expect(said.indexOf(words[locale]), `${kind} ${locale}`).toBeGreaterThan(said.indexOf(notice));
        }
      }
    }
  });

  it("carry it for a person the creator entered, who hears of Linkyo here for the first time", () => {
    for (const locale of ["de", "en", "ar"] as const) {
      const mail = bookingEmail({ ...inputFor("confirmation", locale), snapshot: snapshot("confirmation", "visitor", locale, {}, {}, { source: "owner" }) }, t(locale));
      expect(hrefs(mail.html)).toContain(privacy(locale));
    }
  });

  it("refuse a snapshot without an address or a booking", () => {
    const input = inputFor("confirmation", "de");
    expect(() => bookingEmail({ ...input, snapshot: { ...input.snapshot, visitor: { locale: "de" } } }, t("de"))).toThrow(BookingMailError);
    expect(() => bookingEmail({ ...input, snapshot: { kind: "confirmation", visitor: { email: "a@b.example" } } }, t("de"))).toThrow(BookingMailError);
    expect(() => bookingEmail({ ...inputFor("owner_new", "de"), snapshot: { ...inputFor("owner_new", "de").snapshot, owner: { locale: "de" } } }, t("de"))).toThrow(BookingMailError);
  });
});

describe("invites (ADR 0110 §13, EW13–EW15)", () => {
  const parsed = (kind: BookingMailKind, locale: EmailLocale = "de", extra?: Partial<BookingMailInput>) => {
    const mail = bookingEmail({ ...inputFor(kind, locale), ...extra }, t(locale));
    const file = mail.attachments?.[0];
    return { mail, file, calendar: file ? parseCalendar(decode(file.content)) : null };
  };

  it("the confirmation carries a REQUEST with SEQUENCE 0, the bare UUID, the organizer and one attendee", () => {
    const { file, calendar } = parsed("confirmation");
    expect(file?.type).toBe("text/calendar; method=REQUEST; charset=UTF-8");
    expect(prop(calendar ?? undefined, "METHOD")?.value).toBe("REQUEST");
    const event = vevent(calendar!);
    expect(prop(event, "UID")?.value).toBe(ID);
    expect(prop(event, "SEQUENCE")?.value).toBe("0");
    expect(prop(event, "ORGANIZER")?.value).toBe(`mailto:${SENDER}`);
    expect(prop(event, "ORGANIZER")?.params.CN).toBe("Chili Massagen über Linkyo");
    expect(event?.properties.filter((property) => property.name === "ATTENDEE").map((property) => property.value)).toEqual(["mailto:ana@example.com"]);
    expect(prop(event, "DESCRIPTION")?.value).toContain(MANAGE.link);
  });

  it("a move keeps the UID with the next SEQUENCE; a cancel is METHOD:CANCEL", () => {
    const moved = parsed("updated", "en", { snapshot: snapshot("updated", "visitor", "en", {}, {}, { sequence: 1 }) });
    expect(prop(vevent(moved.calendar!), "SEQUENCE")?.value).toBe("1");
    expect(prop(vevent(moved.calendar!), "UID")?.value).toBe(ID);
    const cancelled = parsed("cancelled", "ar", { snapshot: snapshot("cancelled", "visitor", "ar", { reason: "account_deleted" }, {}, { sequence: 2 }) });
    expect(cancelled.file?.type).toBe("text/calendar; method=CANCEL; charset=UTF-8");
    expect(prop(cancelled.calendar ?? undefined, "METHOD")?.value).toBe("CANCEL");
    expect(prop(vevent(cancelled.calendar!), "SEQUENCE")?.value).toBe("2");
    expect(cancelled.mail.text.replace(/[\u2068\u2069]/g, "")).toContain("لم تعد المواعيد لدى Chili Massagen متاحة عبر Linkyo");
  });

  it("the creator's copy has the dashboard link, the creator as the one attendee and never a manage link (EW13)", () => {
    for (const kind of ["owner_new", "owner_changed", "owner_cancelled"] as const) {
      const { mail, calendar } = parsed(kind);
      const event = vevent(calendar!);
      expect(prop(event, "DESCRIPTION")?.value).toContain(`${SITE}/de/app/bookings`);
      expect(event?.properties.filter((property) => property.name === "ATTENDEE").map((property) => property.value)).toEqual(["mailto:chili@example.com"]);
      expect(mail.text + mail.html + decode(mail.attachments?.[0]?.content ?? new Uint8Array())).not.toContain("termin#");
      expect(mail.fromName).toBe("Linkyo");
      expect(mail.replyTo).toBeUndefined();
    }
    expect(parsed("owner_request").file).toBeUndefined();
  });

  it("no invite for a request, a decline, a code, a reminder or a link e-mail; add-to-calendar links carry no manage link", () => {
    for (const kind of ["request_received", "declined", "code", "reminder", "link_resend", "notify_email_code", "calendar_stale"] as const) expect(parsed(kind).file, kind).toBeUndefined();
    const { mail } = parsed("confirmation");
    const calendarLinks = hrefs(mail.html).filter((href) => (CALENDAR_HOSTS as readonly string[]).includes(new URL(href).hostname));
    expect(calendarLinks).toHaveLength(3);
    for (const href of calendarLinks) {
      expect(href).not.toMatch(/termin|LY-7K2M9Q|ABCD2345EF/);
      expect(href).toContain("Klassische%20Massage");
    }
  });
});

describe("e-mails to the creator", () => {
  it("go out in owner_locale: an Arabic dashboard's owner_new is Arabic and right to left on a German page", () => {
    const base = inputFor("owner_new", "ar");
    const input = { ...base, snapshot: { ...base.snapshot, visitor: { ...(base.snapshot.visitor as object), locale: "de" } } };
    expect(bookingMailLocale(input)).toBe("ar");
    const mail = bookingEmail(input, t("ar"));
    expect(mail.locale).toBe("ar");
    expect(mail.html).toContain('<html lang="ar" dir="rtl">');
    expect(mail.subject).toMatch(/^حجز جديد/);
    expect(mail.text).toContain("ana@example.com");
    expect(mail.text).toContain("+49 170 1234567");
    expect(mail.text).toContain("Bitte ruhig");
  });

  it("the notification address's code goes to that address", () => {
    const mail = bookingEmail(inputFor("notify_email_code", "en"), t("en"));
    expect(mail.to).toBe("notify@chili.example");
    expect(mail.text).toContain("654321");
  });
});

describe("the calendar that cannot be read (calendar_stale, ADR 0110 §11, §12)", () => {
  const stale = (locale: EmailLocale, extra: Parameters<typeof staleSnapshot>[1] = {}) => bookingEmail({ ...inputFor("calendar_stale", locale), snapshot: staleSnapshot(locale, extra) }, t(locale));
  /** The words as read: the isolates and the marks that keep a server's name from becoming a link gone. */
  const words = (text: string) => text.replace(/\u200c|\u2068|\u2069/g, "");

  it("goes to the creator from Linkyo, says since when in the creator's zone, and opens the calendars", () => {
    const mail = stale("de");
    expect(mail).toMatchObject({ to: "chili@example.com", tag: "booking-calendar-stale", fromName: "Linkyo", subject: "Wir können deinen Kalender nicht lesen" });
    expect(mail.replyTo).toBeUndefined();
    expect(words(mail.text)).toContain("Seit Montag, 1. März 2027, 01:30 Uhr konnten wir deinen Kalender „Privat“ (calendar.google.com) nicht lesen.");
    expect(mail.text).toContain("Wir schreiben dir dazu höchstens einmal am Tag.");
    for (const locale of ["de", "en", "ar"] as const) expect(hrefs(stale(locale).html)).toEqual([`${SITE}/${locale}/app/bookings/options#kalender`]);
    expect(words(stale("en", { owner: { timeZone: "America/New_York" } }).text)).toContain("Since Sunday, February 28, 2027, 19:30 we have not been able to read your calendar “Privat” (calendar.google.com).");
    expect(words(stale("ar", { owner: { timeZone: "Asia/Riyadh" } }).text)).toContain("منذ الاثنين، 1 مارس 2027، 03:30 لم نتمكن من قراءة تقويمك «Privat» (calendar.google.com).");
  });

  it("says what the page does meanwhile, as the creator chose (busy_stale)", () => {
    for (const locale of ["de", "en", "ar"] as const) {
      const [open, closed] = [t(locale)("email.booking.calendarStale.open"), t(locale)("email.booking.calendarStale.closed")];
      expect(stale(locale).text).toContain(open);
      expect(stale(locale).text).not.toContain(closed);
      expect(stale(locale, { busyStale: "closed" }).text).toContain(closed);
      expect(stale(locale, { busyStale: "closed" }).text).not.toContain(open);
    }
  });

  it("says that none of its busy times is known before a first read, and once the purge has deleted them (§17)", () => {
    const missing = {
      de: ["neue und geänderte Termine", "kennen wir die belegten Zeiten darin nicht."],
      en: ["new or changed events", "we do not know its busy times."],
      ar: ["المواعيد الجديدة أو المعدّلة", "لا نعرف الأوقات المشغولة فيه."],
    } as const;
    for (const locale of ["de", "en", "ar"] as const) {
      const [some, all] = missing[locale];
      const kept = stale(locale, { calendar: { known: true } });
      const none = stale(locale, { calendar: { known: false } });
      expect(kept.text).toContain(some);
      expect(kept.text).not.toContain(all);
      expect(none.text).toContain(all);
      expect(none.text).not.toContain(some);
      expect(none.subject).toBe(kept.subject);
    }
  });

  it("holds no address but the dashboard's, even if the row carried the calendar's", () => {
    const address = "https://calendar.google.com/calendar/ical/geheim/basic.ics";
    for (const locale of ["de", "en", "ar"] as const) {
      const mail = stale(locale, { calendar: { url: address, label: `Privat ${address}` } });
      const all = mail.subject + mail.text + mail.html;
      expect(all).not.toMatch(/geheim|basic\.ics/);
      expect(all.match(/https?:\/\/[^\s"<]*/g)?.filter((found) => found !== `${SITE}/${locale}/app/bookings/options#kalender`)).toEqual([]);
    }
  });

  it("writes the server so that no mail client makes a link of it, also when it stands in for the name", () => {
    // SQL calls a calendar without a name after its server, cut to 40 characters.
    const long = "kalender.eine-recht-lange-unterseite.example.org";
    for (const [label, host] of [["calendar.google.com", "calendar.google.com"], [long.slice(0, 40), long]] as const) {
      const mail = stale("de", { calendar: { label, host } });
      expect(words(mail.text)).toContain(`„${label}“ (${host})`);
      expect(mail.text + mail.html).not.toContain("[Link entfernt]");
      // Every dot of the server's name follows a zero-width non-joiner.
      for (const part of [mail.text, mail.html]) expect(part).not.toMatch(/calendar\.google|google\.com|kalender\.eine|example\.org/);
    }
  });

  it("keeps an untrusted label in its place: no link, no markup, and an Arabic one apart in a German mail", () => {
    const mail = stale("de", { calendar: { label: "<b>Praxis</b> evil.example" } });
    expect(mail.text).toContain("„<b>Praxis</b> [Link entfernt]“");
    expect(mail.html).toContain("„&lt;b&gt;Praxis&lt;/b&gt; [Link entfernt]“");
    expect(stale("de", { calendar: { label: "تقويمي 2" } }).text).toContain("„\u2068تقويمي 2\u2069“");
    // Marks in the label neither turn nor end the text around it.
    expect(stale("de", { calendar: { label: "\u2069\u202eتقويمي" } }).text).toContain("„\u2068تقويمي\u2069“");
    expect(stale("ar").text).toContain("«\u2068Privat\u2069»");
    expect(stale("ar", { calendar: { label: "تقويمي" } }).text).toContain("«\u2068تقويمي\u2069»");
    expect(stale("de").text).not.toMatch(/[\u2068\u2069]/);
  });

  it("discreet: the preview says what the page does, not which calendar", () => {
    for (const locale of ["de", "en", "ar"] as const) {
      const mail = stale(locale, { owner: { discreet: true }, busyStale: "closed" });
      const preheader = /<div[^>]*display:none[^>]*>([^&]*)&zwnj;/.exec(mail.html)?.[1];
      expect(preheader).toBe(t(locale)("email.booking.calendarStale.closed"));
      expect(mail.subject).toBe(stale(locale).subject);
      expect(mail.text).toBe(stale(locale, { busyStale: "closed" }).text);
    }
    expect(stale("de").html).not.toContain("display:none");
  });

  it("refuses a snapshot without an address or a calendar", () => {
    for (const extra of [{ owner: { email: null } }, { calendar: { label: null } }, { calendar: { host: null } }, { calendar: { host: "https://calendar.google.com/x" } }, { calendar: { since: null } }]) {
      expect(() => stale("de", extra), JSON.stringify(extra)).toThrow(BookingMailError);
    }
    expect(() => bookingEmail({ ...inputFor("calendar_stale", "de"), snapshot: {} }, t("de"))).toThrow(BookingMailError);
  });
});

describe("the review's relay fixes (§10)", () => {
  it("strips links from the invite's LOCATION, the calendar links, the visit address and the notice's address", () => {
    const studio = bookingEmail({ ...inputFor("confirmation", "de"), snapshot: snapshot("confirmation", "visitor", "de", {}, { legal: { name: "Chili Rossi", address: "Lange Reihe 5 www.evil.example", email: "hallo@chili.example" } }, { placeLabel: "Studio evil.example", placeDetail: "Siehe https://evil.example/map" }) }, t("de"));
    const ics = new TextDecoder().decode(studio.attachments?.[0]?.content);
    expect(ics).not.toContain("evil.example");
    expect(studio.html).not.toContain("evil.example");
    expect(studio.text).not.toContain("evil.example");
    const visit = bookingEmail({ ...inputFor("confirmation", "de"), snapshot: { ...snapshot("confirmation", "visitor", "de", {}, {}, { placeKind: "visit", placeLabel: "Hausbesuch", placeDetail: "Hamburg" }), visitor: { name: "Ana", email: "ana@example.com", phone: null, address: "Weg 1, bit.ly/x", note: null, locale: "de", timeZone: "Europe/Berlin" } } }, t("de"));
    expect(`${visit.text}${visit.html}${new TextDecoder().decode(visit.attachments?.[0]?.content)}`).not.toContain("bit.ly");
  });

  it("drops zero-width and bidi marks from the From name, so they cannot hide a staff word; plain names stay", () => {
    expect(senderName("Lin\u200Bkyo Hilfe", "chili")).toBe("chili");
    expect(senderName("Sup\u202Eport", "chili")).toBe("chili");
    expect(senderName("أماني", "amani")).toBe("أماني");
    expect(senderName("Steam Studio", "steam")).toBe("Steam Studio");
  });

  it("leaves a URL or an e-mail at a sentence's end without isolation marks, so a mail client's link stops in time", () => {
    const mail = bookingEmail(inputFor("confirmation", "ar"), t("ar"));
    expect(mail.text).not.toMatch(/termin\u2069/);
    expect(mail.text).not.toMatch(/\.example\u2069/);
  });
});

describe("Arabic bidi isolation", () => {
  it("sets a phone number, an address and a Latin name apart in an Arabic e-mail, never in a header or the invite", () => {
    const mail = bookingEmail(inputFor("owner_new", "ar"), t("ar"));
    expect(mail.text).toContain("\u2068+49 170 1234567\u2069");
    expect(mail.html).toContain("\u2068Ana Lima\u2069");
    const visitor = bookingEmail(inputFor("confirmation", "ar"), t("ar"));
    expect(visitor.fromName).not.toMatch(/[\u2068\u2069]/);
    expect(new TextDecoder().decode(visitor.attachments?.[0]?.content)).not.toMatch(/[\u2068\u2069]/);
    expect(bookingEmail(inputFor("owner_new", "de"), t("de")).text).not.toMatch(/[\u2068\u2069]/);
  });
});

describe("Arabic plurals in spans", () => {
  it("use one, two, few, many and other", () => {
    const words = (minutes: number) => {
      const mail = bookingEmail({ ...inputFor("confirmation", "ar"), snapshot: snapshot("confirmation", "visitor", "ar", {}, { cancelUntilMinutes: minutes }) }, t("ar"));
      return (mail.text.split("\n").find((line) => line.startsWith("يمكنك التغيير")) ?? "").replace(/[\u2068\u2069]/g, "");
    };
    expect(words(1440)).toContain("بـيوم واحد");
    expect(words(2880)).toContain("بـيومين");
    expect(words(3 * 1440)).toContain("3 أيام");
    expect(words(11 * 60)).toContain("11 ساعة");
    expect(words(45)).toContain("45 دقيقة");
    expect(words(0)).toBe("يمكنك التغيير أو الإلغاء حتى موعد البدء.");
  });
});

describe("the B5 review's mail fixes", () => {
  const LOCALES = ["de", "en", "ar"] as const;
  const DISCREET_KINDS = ["confirmation", "request_received", "updated", "cancelled", "declined", "reminder", "owner_new", "owner_request", "owner_changed", "owner_cancelled"] as const;
  const discreet = (kind: BookingMailKind, locale: EmailLocale) => {
    const base = inputFor(kind, locale);
    return bookingEmail({ ...base, snapshot: { ...base.snapshot, owner: { ...(base.snapshot.owner as object), discreet: true } } }, t(locale));
  };
  /** What a mail client shows as the preview: the body's text, tags and the padding's invisible characters gone. */
  const entities = (html: string) => html.replaceAll("&zwnj;", "\u200c").replaceAll("&nbsp;", "\u00a0").replaceAll("&amp;", "&").replaceAll("&#39;", "'").replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">");
  const bodyText = (html: string) => entities((html.split(/<body[^>]*>/)[1] ?? "").replace(/<[^>]+>/g, " ")).replace(/[\u200c\u00a0\u2068\u2069]/g, " ").replace(/\s+/g, " ").trim();
  const visible = (html: string) => bodyText(html.replace(/<div[^>]*display:none[^>]*>[\s\S]*?<\/div>/, ""));
  const plainText = (text: string) => text.replace(/[\u2068\u2069]/g, "").replace(/\s+/g, " ");

  it("F1: a discreet mail keeps the service out of the preview: a preheader, and no 'What' line in the first 200 characters", () => {
    for (const kind of DISCREET_KINDS) {
      for (const locale of LOCALES) {
        const mail = discreet(kind, locale);
        const where = `${kind} · ${locale}`;
        // The preheader: hidden, at the top of the body, the lead and then padding, so the preview holds nothing else.
        const dir = locale === "ar" ? "rtl" : "ltr";
        expect(mail.html, where).toMatch(new RegExp(`<body[^>]*>\\n<div lang="${locale}" dir="${dir}" style="display:none;[^"]*">[^<]+(&zwnj;&nbsp;){50,}</div>\\n<div lang="${locale}" dir="${dir}"`));
        expect(bodyText(mail.html).slice(0, 200), where).not.toContain("Klassische");
        expect(visible(mail.html).slice(0, 200), where).not.toContain("Klassische");
        expect(plainText(mail.text).slice(0, 200), where).not.toContain("Klassische");
        // The service is still in the mail, further down.
        expect(mail.text, where).toContain("Klassische Massage");
      }
    }
    // Not discreet: no preheader, the 'What' line where it was.
    const open = bookingEmail(inputFor("confirmation", "de"), t("de"));
    expect(open.html).not.toContain("display:none");
    expect(open.text.split("\n")[2]).toBe("Was: Klassische Massage");
  });

  it("F2: a cancelled or declined mail does not offer to change the appointment or promise a call or a link", () => {
    for (const locale of LOCALES) {
      const words = t(locale);
      for (const placeKind of ["phone", "video"] as const) {
        for (const [kind, reason] of [["cancelled", "owner"], ["declined", "owner"], ["declined", "lapsed"]] as const) {
          const base = inputFor(kind, locale);
          const mail = bookingEmail({ ...base, snapshot: snapshot(kind, "visitor", locale, { reason }, {}, { placeKind, placeLabel: placeKind, placeDetail: null }) }, words);
          const text = plainText(mail.text);
          const where = `${kind} ${reason} ${placeKind} · ${locale}`;
          expect(text, where).not.toContain(plainText(words("email.booking.manage")));
          expect(text, where).toContain(plainText(words("email.booking.manageOpen")));
          for (const key of ["videoLater", "phoneVisitor", "phoneVisitorNoNumber"]) expect(text, `${where} ${key}`).not.toContain(plainText(words(`email.booking.${key}`, { name: "Chili Massagen" })));
        }
      }
    }
  });

  it("F3: the creator reads the visitor's reason in owner_cancelled, without its links", () => {
    const base = inputFor("owner_cancelled", "de");
    const mail = bookingEmail({ ...base, snapshot: { ...base.snapshot, visitorReason: "Ich bin krank, siehe evil.example/x" } }, t("de"));
    expect(mail.text).toContain("Grund von Ana Lima:");
    expect(mail.text).toContain("„Ich bin krank, siehe [Link entfernt]“");
    expect(mail.text + mail.html).not.toContain("evil.example");
    expect(bookingEmail(base, t("de")).text).not.toContain("Grund von");
  });

  it("the creator reads who cancelled: the visitor, or the Linkyo team (ADR 0110 §15)", () => {
    const words = { de: "Das Linkyo-Team hat den Termin mit Ana Lima abgesagt.", en: "The Linkyo team cancelled the appointment with Ana Lima.", ar: "تم إلغاء الموعد مع" } as const;
    for (const locale of LOCALES) {
      const base = inputFor("owner_cancelled", locale);
      const lead = (over: object) => plainText(bookingEmail({ ...base, snapshot: { ...base.snapshot, ...over } }, t(locale)).text).slice(0, 80);
      expect(lead({ reason: "team" }), locale).toContain(words[locale]);
      expect(lead({}), locale).not.toContain(words[locale]);
      // A visitor's own word travels as `visitorReason`: writing "team" there makes nobody else the author.
      expect(lead({ visitorReason: "team" }), locale).not.toContain(words[locale]);
    }
  });

  it("F4: a reminder after the cut-off neither invites a change nor names the cut-off, and points to the creator", () => {
    const late = (locale: EmailLocale, minutes: number) => bookingEmail({ ...inputFor("reminder", locale), snapshot: snapshot("reminder", "visitor", locale, { reminderMinutes: minutes }) }, t(locale));
    const after = late("de", 120);
    expect(after.text).not.toContain("Ändern oder absagen kannst du bis");
    expect(after.text).not.toContain("Termin ändern oder absagen:");
    expect(after.text).toContain(`Diesen Termin öffnen: ${MANAGE.link}`);
    expect(after.text).toContain("Ändern oder absagen geht jetzt nur noch direkt bei Chili Massagen.");
    const before = late("de", 2880);
    expect(before.text).toContain("Ändern oder absagen kannst du bis 1 Tag vor Beginn.");
    expect(before.text).toContain(`Termin ändern oder absagen: ${MANAGE.link}`);
    for (const locale of ["en", "ar"] as const) expect(late(locale, 60).text).not.toContain(t(locale)("email.booking.manage"));
  });

  it("F5: a lapsed request has its own subject, never 'declined'", () => {
    const lapsed = (locale: EmailLocale, discreetOn: boolean) => bookingEmail({ ...inputFor("declined", locale), snapshot: snapshot("declined", "visitor", locale, { reason: "lapsed" }, { discreet: discreetOn }) }, t(locale));
    expect(lapsed("de", false).subject).toBe("Anfrage abgelaufen: Klassische Massage, Mi., 10. März");
    expect(lapsed("en", false).subject).toMatch(/^Request lapsed: Klassische Massage, /);
    expect(lapsed("ar", false).subject).toMatch(/^انتهت صلاحية الطلب: /);
    expect(lapsed("de", true).subject).toBe("Deine Anfrage für den Mi., 10. März ist abgelaufen");
    expect(bookingEmail(inputFor("declined", "de"), t("de")).subject).toMatch(/^Anfrage abgelehnt: /);
  });

  it("F6: the code's validity names the zone without nested parentheses", () => {
    for (const kind of ["code", "notify_email_code"] as const) {
      for (const locale of LOCALES) {
        const line = plainText(bookingEmail(inputFor(kind, locale), t(locale)).text);
        expect(line, `${kind} · ${locale}`).not.toMatch(/\([^)]*\(/);
      }
    }
    expect(bookingEmail(inputFor("code", "de"), t("de")).text).toContain("Der Code gilt bis 09:10, Mitteleuropäische Zeit (UTC+1). Teile ihn mit niemandem.");
  });

  it("F7: the Arabic leads name the creator and the visitor without a gendered verb", () => {
    const masculine = /(قبِل|سجّل|ألغى|رفض|لم يقبل|لم يعد|سيرسل لك|سيتصل بك|سيخبرك|يطلب|نقل|لم يذكر) \u2068/;
    for (const kind of BOOKING_MAIL_KINDS) {
      const reasons = kind === "cancelled" ? ["owner", "account_deleted", "team", null] : kind === "declined" ? ["owner", "lapsed"] : [null];
      for (const reason of reasons) {
        for (const placeKind of ["phone", "video", "studio"] as const) {
          const base = inputFor(kind, "ar");
          const input = base.snapshot.booking === undefined || base.snapshot.withdrawal !== undefined ? base : { ...base, snapshot: snapshot(kind, base.recipient, "ar", { ...EXTRAS[kind], reason, ...(kind === "confirmation" ? { message: "أهلًا" } : {}) }, {}, { placeKind, placeDetail: null }) };
          const mail = bookingEmail(input, t("ar"));
          expect(mail.text, `${kind} ${String(reason)} ${placeKind}`).not.toMatch(masculine);
        }
      }
    }
  });

  it("F12: the creator's button and invite open the booking itself, and a request says by when to answer", () => {
    const request = bookingEmail(inputFor("owner_request", "de"), t("de"));
    expect(hrefs(request.html)).toContain(`${SITE}/de/app/bookings?booking=${ID}`);
    expect(request.text).toContain("Antworte bis Montag, 1. März 2027, 09:10, sonst läuft die Anfrage ab.");
    const ownerNew = bookingEmail(inputFor("owner_new", "en"), t("en"));
    expect(prop(vevent(parseCalendar(decode(ownerNew.attachments?.[0]?.content ?? new Uint8Array()))), "DESCRIPTION")?.value).toContain(`${SITE}/en/app/bookings?booking=${ID}`);
    expect(ownerNew.text).not.toContain("Answer by");
    for (const locale of ["en", "ar"] as const) expect(plainText(bookingEmail(inputFor("owner_request", locale), t(locale)).text), locale).toContain("09:10");
  });

  it("F13: English mails say 'booking number' like the manage page, and 'email' like the dashboard", () => {
    const visitor = bookingEmail(inputFor("confirmation", "en"), t("en"));
    expect(visitor.text).toContain("Booking number: LY-7K2M9Q");
    expect(visitor.text).toContain("enter the booking number and the code.");
    for (const kind of BOOKING_MAIL_KINDS) {
      const mail = bookingEmail(inputFor(kind, "en"), t("en"));
      expect(mail.subject + mail.text, kind).not.toMatch(/e-mail|booking reference/i);
    }
  });

  it("F14: the invite's file name is in the mail's language", () => {
    const name = (kind: BookingMailKind, locale: EmailLocale) => bookingEmail(inputFor(kind, locale), t(locale)).attachments?.[0]?.name;
    expect([name("confirmation", "de"), name("cancelled", "de")]).toEqual(["termin.ics", "absage.ics"]);
    expect([name("confirmation", "en"), name("cancelled", "en")]).toEqual(["appointment.ics", "cancellation.ics"]);
    expect([name("confirmation", "ar"), name("cancelled", "ar")]).toEqual(["appointment.ics", "cancellation.ics"]);
  });
});
