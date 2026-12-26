import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import { holidaysBetween } from "@/features/bookings/holidays";
import { BOOKING_LIMITS } from "@/features/bookings/limits";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { BOOKING_FILTERS, CALENDAR_ERRORS, GATE_REASONS, PLACE_KINDS } from "./types";

/*
 * Buchungen's words (ADR 0110 §1, §14; plan B6): every string formats without an ICU error in de, en and ar, keeps
 * the same placeholders in every language, and Arabic writes Western digits, the tanween "ًا" (never "اً") and all
 * six plural forms.
 */

type Messages = Record<string, unknown>;
const FILES = { de, en, ar } as Record<"de" | "en" | "ar", Messages>;
const LOCALES = ["de", "en", "ar"] as const;

function leaves(node: unknown, prefix: string, out = new Map<string, string>()): Map<string, string> {
  if (typeof node === "string") out.set(prefix, node);
  else if (node && typeof node === "object") for (const [key, value] of Object.entries(node)) leaves(value, `${prefix}.${key}`, out);
  return out;
}

const words = Object.fromEntries(
  LOCALES.map((locale) => {
    const app = FILES[locale].app as Messages;
    const out = leaves(app.bookings, "app.bookings");
    out.set("app.nav.bookings", (app.nav as Messages).bookings as string);
    out.set("app.meta.bookings", (app.meta as Messages).bookings as string);
    return [locale, out];
  }),
) as Record<(typeof LOCALES)[number], Map<string, string>>;

/**
 * The arguments a message names, `{name}` and `{count, plural, …}`, read the way ICU reads them: inside a plural or a
 * select, `one {…}` is a branch, not an argument, and the branch's own arguments count.
 */
function argumentsOf(message: string): string[] {
  const found = new Set<string>();
  let at = 0;
  const skipSpace = () => {
    while (at < message.length && /\s/.test(message[at] ?? "")) at += 1;
  };
  const word = () => {
    const start = at;
    while (at < message.length && /[\w=-]/.test(message[at] ?? "")) at += 1;
    return message.slice(start, at);
  };
  // Text up to the `}` that closes it (or the end), with its arguments.
  const text = (): void => {
    while (at < message.length) {
      const char = message[at];
      if (char === "}") return;
      if (char === "{") argument();
      else at += 1;
    }
  };
  const argument = (): void => {
    at += 1;
    skipSpace();
    const name = word();
    if (name) found.add(name);
    skipSpace();
    if (message[at] === ",") {
      at += 1;
      skipSpace();
      const type = word();
      skipSpace();
      if (type === "plural" || type === "select" || type === "selectordinal") {
        if (message[at] === ",") at += 1;
        // Branches: `selector {text}` until the argument closes.
        while (at < message.length && message[at] !== "}") {
          skipSpace();
          if (message[at] === "{") {
            at += 1;
            text();
            at += 1;
          } else if (message[at] !== "}") at += 1;
        }
      } else {
        while (at < message.length && message[at] !== "}") at += 1;
      }
    }
    at += 1;
  };
  text();
  return [...found].sort();
}

type Values = Record<string, string | number | ((chunks: string) => string)>;

function valuesFor(message: string, count: number): Values {
  const values: Values = {};
  // A tag, such as `<bdi>` around a visitor's name: what stands in it.
  for (const [, tag] of message.matchAll(/<(\w+)>/g)) if (tag) values[tag] = (chunks) => chunks;
  for (const name of argumentsOf(message)) if (name) values[name] = "X";
  for (const [, name] of message.matchAll(/\{\s*(\w+)\s*,\s*plural\b/g)) if (name) values[name] = count;
  return values;
}

describe("Buchungen's words", () => {
  it("are the same keys in de, en and ar", () => {
    expect([...words.en.keys()].sort()).toEqual([...words.de.keys()].sort());
    expect([...words.ar.keys()].sort()).toEqual([...words.de.keys()].sort());
    expect(words.de.size).toBeGreaterThan(400);
  });

  for (const locale of LOCALES) {
    it(`format without an ICU error (${locale})`, () => {
      const t = createTranslator({ locale, messages: FILES[locale] });
      const format = (key: string, values: Values) => (t as unknown as { markup: (key: string, values: Values) => string }).markup(key, values);
      for (const [key, message] of words[locale]) {
        // Arabic picks a different form for 0, 1, 2, 3–10, 11–99 and 100+.
        for (const count of [0, 1, 2, 3, 11, 100]) {
          const text = format(key, valuesFor(message, count));
          expect(text, key).not.toBe(key);
          expect(text, key).not.toMatch(/[{}<>]/);
        }
      }
    });
  }

  it("keep the same placeholders in every language", () => {
    expect(argumentsOf("{count, plural, =0 {Keine} one {Einmal für {name}} other {# Mal}} in {zone}")).toEqual(["count", "name", "zone"]);
    for (const [key, message] of words.de) {
      expect(argumentsOf(words.en.get(key) ?? ""), `en ${key}`).toEqual(argumentsOf(message));
      expect(argumentsOf(words.ar.get(key) ?? ""), `ar ${key}`).toEqual(argumentsOf(message));
    }
  });

  it("write Arabic with Western digits and the tanween ًا", () => {
    for (const [key, message] of words.ar) {
      expect(message, key).not.toMatch(/[٠-٩۰-۹]/);
      expect(message, key).not.toContain("اً");
    }
  });

  it("give every Arabic plural all six forms", () => {
    const plurals = [...words.ar].filter(([, message]) => /\{\s*\w+\s*,\s*plural\b/.test(message));
    expect(plurals.length).toBeGreaterThanOrEqual(8);
    for (const [key, message] of plurals) for (const form of ["zero", "one", "two", "few", "many", "other"]) expect(message, `${key}: ${form}`).toMatch(new RegExp(`[\\s,]${form}\\s*\\{`));
  });

  it("hold ADR 0110 §1's words for the place, the panes, Abwesenheit and Gebucht von", () => {
    const pick = (locale: (typeof LOCALES)[number], key: string) => words[locale].get(`app.bookings.${key}`);
    expect(LOCALES.map((locale) => words[locale].get("app.nav.bookings"))).toEqual(["Buchungen", "Bookings", "الحجوزات"]);
    expect(LOCALES.map((locale) => pick(locale, "actions.timeOff"))).toEqual(["Abwesenheit eintragen", "Add time off", "أضف إجازة"]);
    expect(LOCALES.map((locale) => pick(locale, "week.cells.timeOff"))).toEqual(["Abwesenheit", "Time off", "إجازة"]);
    expect(LOCALES.map((locale) => pick(locale, "detail.bookedBy"))).toEqual(["Gebucht von", "Booked by", "حجز بواسطة"]);
    // E-mails wait in the outbox until plan B5 sends them.
    expect(LOCALES.map((locale) => pick(locale, "mail.state.queued"))).toEqual(["Wartet", "Waiting", "بالانتظار"]);
    expect(pick("de", "detail.lapsed")).toContain("inzwischen abgelaufen");
    expect(pick("de", "move.outside")).toBe("Auch außerhalb meiner Zeiten");
    expect(pick("de", "options.reasons.publish")).toBe("Jetzt veröffentlichen");
    expect(pick("de", "services.places.confirmFirst")).toBe("Hausbesuche erst bestätigen (empfohlen)");
  });

  it("name every filter, gate reason and place kind the screens use", () => {
    for (const locale of LOCALES) {
      for (const filter of BOOKING_FILTERS) {
        expect(words[locale].get(`app.bookings.filter.${filter}`), `${locale} filter ${filter}`).toBeTruthy();
        expect(words[locale].get(`app.bookings.empty.${filter}`), `${locale} empty ${filter}`).toBeTruthy();
      }
      for (const reason of GATE_REASONS) expect(words[locale].get(`app.bookings.gate.reasons.${reason}`), `${locale} ${reason}`).toBeTruthy();
      const places = (FILES[locale].booking as { block: { places: Record<string, string> } }).block.places;
      for (const kind of PLACE_KINDS) expect(places[kind], `${locale} ${kind}`).toBeTruthy();
    }
  });

  it("tell somebody without a session to sign in again, and a suspended account or a blocked address to ask the support", () => {
    const pick = (key: string) => LOCALES.map((locale) => words[locale].get(`app.bookings.errors.${key}`));
    expect(pick("signedOut")).toEqual(["Bitte melde dich erneut an.", "Please sign in again.", "يُرجى تسجيل الدخول مرة أخرى."]);
    const [de, en, ar] = pick("forbidden");
    expect(de).toMatch(/Konto.*Netz.*Linkyo-Support\.$/);
    expect(en).toMatch(/account.*network.*Linkyo support\.$/);
    expect(ar).toMatch(/الحساب.*الشبكة.*دعم Linkyo\.$/);
  });

  it("say what really happens to the person: told by e-mail, or to be told by you, by name (ADR 0110 §14)", () => {
    for (const locale of LOCALES) for (const key of ["toast.mailed", "toast.noMail", "toast.mailCapped", "add.capped", "dialogs.cancel.mailed", "dialogs.cancel.noMail"]) expect(words[locale].get(`app.bookings.${key}`), `${locale} ${key}`).toContain("{name}");
  });

  it("never promise a closed holiday to somebody without a Bundesland: nothing is closed then, not even at Christmas", () => {
    expect(holidaysBetween(null, "2026-12-25", "2026-12-26")).toEqual([]);
    const key = (name: string) => `app.bookings.hours.holidays.${name}`;
    const said = { de: ["offen", "jedem Feiertag"], en: ["open", "every public holiday"], ar: ["مفتوح", "كل العطلات الرسمية"] } as const;
    for (const locale of LOCALES) {
      expect(words[locale].get(key("noRegion")), locale).toContain(said[locale][0]);
      expect(words[locale].get(key("noRegionHint")), locale).toContain(said[locale][1]);
    }
  });

  it("say in the contract's short points what stays past the period: the e-mail service's three things and the proofs, never one of them alone", () => {
    const said = { de: ["E-Mail-Dienst", "Betreff", "länger"], en: ["email service", "subject", "longer"], ar: ["خدمة البريد الإلكتروني", "الموضوع", "أطول"] } as const;
    const months = String(BOOKING_LIMITS.purgeProofMonths);
    for (const locale of LOCALES) {
      const point = words[locale].get("app.bookings.options.dpa.points.deletion");
      for (const word of [...said[locale], `${months} ${{ de: "Monate", en: "months", ar: "شهرًا" }[locale]}`]) expect(point, locale).toContain(word);
      for (const [key, text] of words[locale]) if (key === "app.bookings.options.dpa.points.deletion" || key.startsWith("help.articles.buchungsdaten.")) expect(text, `${locale} ${key}`).not.toMatch(/Nur der E-|Only the e|وحدها/u);
    }
  });

  it("call the legal notice in the setup what Einstellungen calls it", () => {
    for (const locale of LOCALES) {
      const { settings } = FILES[locale].app as { settings: { panes: { legal: string } } };
      expect(words[locale].get("app.bookings.setup.legal.notice"), locale).toBe(settings.panes.legal);
    }
  });

  it("name every way a calendar's read can fail", () => {
    for (const locale of LOCALES) {
      const named = [...words[locale].keys()].filter((key) => key.startsWith("app.bookings.options.calendars.errors.")).map((key) => key.split(".").at(-1));
      expect(named.sort(), locale).toEqual([...CALENDAR_ERRORS].sort());
    }
  });
});

/*
 * No word offers to link a Google, Microsoft or iCloud account (ADR 0110 §13, plan B7): there is no such link before B9.
 * Read in every place that speaks of the owner's calendar: the dashboard, the help article, the e-mails and the feed.
 */
describe("the words about calendars", () => {
  const PLACES = ["app.bookings", "help.articles.kalender", "email.booking", "booking.ics"] as const;
  const SERVICE = "(google|microsoft|outlook|icloud)";
  const LINK = "(verbinden|verbunden|verbinde|connect|ربط)";
  const offers = [new RegExp(`${SERVICE}[^.]{0,40}${LINK}`, "iu"), new RegExp(`${LINK}[^.]{0,40}${SERVICE}`, "iu")];
  const at = (locale: (typeof LOCALES)[number], path: string) => path.split(".").reduce<unknown>((node, key) => (node as Messages | undefined)?.[key], FILES[locale]);

  it("are there in all four places, in every language", () => {
    for (const locale of LOCALES) for (const place of PLACES) expect(leaves(at(locale, place), place).size, `${locale} ${place}`).toBeGreaterThan(0);
  });

  it("never offer to connect a calendar service", () => {
    for (const bad of ["Google Kalender verbinden", "Connect Outlook", "ربط تقويم Google", "Verbinde dich mit iCloud"]) expect(offers.some((pattern) => pattern.test(bad)), bad).toBe(true);
    for (const locale of LOCALES)
      for (const place of PLACES)
        for (const [key, message] of leaves(at(locale, place), place)) for (const pattern of offers) expect(message, `${locale} ${key}`).not.toMatch(pattern);
  });

  /** Every place that says something, for the three languages: the word it has to hold (or must not). */
  const say = (path: string, pattern: Record<(typeof LOCALES)[number], RegExp>) => {
    for (const locale of LOCALES) expect(at(locale, path), `${locale} ${path}`).toMatch(pattern[locale]);
  };
  const sayNot = (path: string, pattern: Record<(typeof LOCALES)[number], RegExp>) => {
    for (const locale of LOCALES) expect(at(locale, path), `${locale} ${path}`).not.toMatch(pattern[locale]);
  };
  const GROUP = "app.bookings.options.calendars";
  const HELP = "help.articles.kalender.body";
  const STALE = "email.booking.calendarStale";

  it("say wherever all-day events and busy times are promised that an event marked free does not count (ADR 0110 §13)", () => {
    const free = { de: /„Frei“ stehen, zählen nicht\./, en: /marked “free” in your calendar do not count\./, ar: /«متاح» لا تُحتسب\./ };
    say(`${GROUP}.allDayHelp`, free);
    say(`${HELP}.2`, free);
    say(`${GROUP}.allDayHelp`, { de: /Aus: Linkyo beachtet nur Termine mit Uhrzeit\.$/, en: /Off: Linkyo only counts events with a time\.$/, ar: /عند الإيقاف: يراعي Linkyo المواعيد ذات الوقت المحدد فقط\.$/ });
  });

  it("never say in Arabic that the addresses are not kept, and call buffers what their setting calls them", () => {
    for (const path of [`${GROUP}.busyLead`, `${HELP}.2`]) {
      expect(at("ar", path), path).not.toContain("دون العناوين");
      expect(at("ar", path), path).toContain("دون أسماء المواعيد");
    }
    expect(at("ar", `${HELP}.2`)).not.toContain("استراحة");
    expect(at("ar", `${HELP}.2`)).toContain("الفواصل الزمنية");
  });

  it("give advice for a dead address that can be followed: it is never shown, so the calendar is removed and added again", () => {
    say(`${GROUP}.errors.gone`, { de: /Entfern den Kalender und füg ihn mit der neuen Adresse wieder hinzu\./, en: /Remove the calendar and add it again with its new address\./, ar: /أزل التقويم ثم أضفه من جديد بعنوانه الجديد\./ });
    sayNot(`${STALE}.action`, { de: /Prüf die Adresse/, en: /Check the address/, ar: /تحقق من العنوان/ });
  });

  it("say what is missing while a calendar cannot be read: its new and changed events, not all of them (the last copy still counts)", () => {
    say("email.booking.lead.calendar_stale", { de: /sehen wir neue und geänderte Termine darin nicht\.$/, en: /we do not see new or changed events in it\.$/, ar: /لا نرى المواعيد الجديدة أو المعدّلة فيه\.$/ });
  });

  it("say when the kept times are deleted, and that nothing is known of the calendar then (ADR 0110 §17)", () => {
    const days = String(BOOKING_LIMITS.purgeClosedDays);
    say(`${HELP}.3`, { de: new RegExp(`Nach ${days} Tagen ohne Lesen löscht Linkyo die gemerkten Zeiten\\.$`), en: new RegExp(`After ${days} days without a read, Linkyo deletes the times it kept\\.$`), ar: new RegExp(`بعد ${days} يومًا دون قراءة يحذف Linkyo الأوقات التي احتفظ بها\\.$`) });
    say("email.booking.lead.calendarStaleUnknown", { de: /kennen wir die belegten Zeiten darin nicht\.$/, en: /we do not know its busy times\.$/, ar: /لا نعرف الأوقات المشغولة فيه\.$/ });
  });

  it("promise one e-mail a day per calendar, as the database writes them", () => {
    const each = { de: /höchstens eine am Tag je Kalender\./, en: /at most one a day per calendar\./, ar: /رسالة واحدة في اليوم على الأكثر لكل تقويم\./ };
    say(`${GROUP}.staleChoiceHelp`, each);
    say(`${HELP}.3`, each);
  });

  it("say that Linkyo reads the calendars by itself only while bookings are on", () => {
    say(`${GROUP}.off`, { de: /Solange Buchungen aus sind/, en: /While bookings are off/, ar: /ما دامت الحجوزات متوقفة/ });
    say(`${HELP}.2`, { de: /Solange du Buchungen annimmst, liest Linkyo sie alle 15 Minuten/, en: /While you accept bookings, Linkyo reads them every 15 minutes/, ar: /ما دمت تستقبل الحجوزات، يقرأها Linkyo كل 15 دقيقة/ });
  });

  it("name both reasons why a time is refused: the calendar holds it, or it could not be read", () => {
    say("app.bookings.warnings.busy", { de: /, oder ein Kalender wurde nicht gelesen$/, en: /, or a calendar was not read$/, ar: /، أو لم يُقرأ أحد التقويمات$/ });
  });

  it("never speak of connecting in Optionen › Kalender", () => {
    for (const locale of LOCALES)
      for (const [key, message] of leaves(at(locale, "app.bookings.options.calendars"), "calendars")) expect(message, `${locale} ${key}`).not.toMatch(/verbind|verbund|connect|ربط/iu);
  });
});
