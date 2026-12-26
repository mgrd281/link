import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import { REMINDER_MAX, REMINDER_PRESETS } from "@/features/app/bookings/reminder-choice";
import { spanText } from "@/features/app/bookings/span";
import { holidaysBetween } from "@/features/bookings/holidays";
import { BOOKING_LIMITS } from "@/features/bookings/limits";
import { SITE_NUMBERS } from "@/features/marketing/pages/numbers";
import { plainTags } from "@/features/marketing/pages/text";
import { sitePath } from "@/i18n/pathnames";
import { routing } from "@/i18n/routing";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { articleKeys, articleListed, HELP_ARTICLES, HELP_GROUPS, HELP_SLUGS, helpHref, isHelpSlug, listedGroups, type HelpArticle } from "./articles";
import { HELP_QUESTIONS } from "./questions";
import { helpFold, matchArticles, queryWords, type SearchableArticle } from "./search";

/**
 * The help articles as data (stable slugs, every article in three languages) and their search, read
 * as the help page reads them: the words of each article with the `<bdi>` markup taken out, the numbers
 * from code (SITE_NUMBERS), as a build that counts pages (`statistics`) or not, and runs tour dates from
 * Ticketmaster (`tourDates`) and bookings (`bookings`) or not. A message that does not format (a missing number,
 * a broken tag) fails here instead of showing its key.
 */
const FILES = { de, en, ar } as const;
type Locale = keyof typeof FILES;

function articlesIn(locale: Locale, statistics = true, publishing = true, tourDates = true, bookings = true, bookingReminders = bookings): SearchableArticle[] {
  const t = createTranslator({
    locale,
    messages: FILES[locale],
    onError: (error) => {
      throw error;
    },
  });
  const plain = (key: string) => t.markup(key as never, { ...SITE_NUMBERS, ...plainTags } as never);
  // As the help page lists them: an article that follows a switch (`requires`) shows only while it is on.
  return HELP_ARTICLES.filter((article) => articleListed(article, { statistics, publishing, bookings, bookingReminders })).map((article) => {
    const base = `help.articles.${article.slug}`;
    const { summary, body } = articleKeys(article, (t.raw(`${base}.body` as never) as string[]).length, { statistics, tourDates, bookings });
    const words = `${base}.words`;
    return { slug: article.slug, title: plain(`${base}.title`), summary: plain(summary), body: body.map(plain), words: t.has(words as never) ? plain(words) : undefined };
  });
}

describe("help articles", () => {
  it("have stable, unique slugs that other places may link to", () => {
    expect(new Set(HELP_SLUGS).size).toBe(HELP_SLUGS.length);
    // Renaming a slug breaks links from the dashboard (WP4.5): the list only grows.
    expect(HELP_SLUGS).toEqual([
      "registrieren",
      "willkommen",
      "seitenadresse",
      "app",
      "bloecke",
      "projekte",
      "vorlagen",
      "design",
      "veroeffentlichen",
      "sprachen",
      "buchungen-einrichten",
      "buchungszeiten",
      "zeitzonen",
      "termin-buchen",
      "buchungen-aendern",
      "erinnerungen",
      "kalender",
      "buchungsdaten",
      "teilen",
      "statistik",
      "kosten",
      "datenschutz-seite",
      "impressum",
      "konto-loeschen",
    ]);
    for (const slug of HELP_SLUGS) expect(slug).toMatch(/^[a-z][a-z-]*$/);
    expect(isHelpSlug("statistik")).toBe(true);
    expect(isHelpSlug("nope")).toBe(false);
    expect(helpHref("ar", "statistik")).toBe("/ar/help#statistik");
    expect(helpHref("de")).toBe("/de/hilfe");
    // href.ts writes the page's word itself (Home's first load); the table is i18n/pathnames.ts.
    for (const locale of routing.locales) expect(helpHref(locale, "impressum")).toBe(`/${locale}${sitePath(locale, "/hilfe#impressum")}`);
  });

  it("cover the topics the brief names, each in a known group", () => {
    for (const article of HELP_ARTICLES) expect(HELP_GROUPS).toContain(article.group);
    for (const group of HELP_GROUPS) expect(HELP_ARTICLES.some((article) => article.group === group), group).toBe(true);
  });

  for (const locale of ["de", "en", "ar"] as const) {
    it(`${locale}: every article has a title, a short answer and a body of whole paragraphs`, () => {
      for (const article of articlesIn(locale)) {
        expect(article.title.length, article.slug).toBeGreaterThan(3);
        expect(article.summary.length, article.slug).toBeGreaterThan(10);
        // "kosten" is only the website's own answers.
        expect(article.body.length + (article.slug in HELP_QUESTIONS ? 1 : 0), article.slug).toBeGreaterThan(0);
        for (const paragraph of [article.title, article.summary, ...article.body]) expect(paragraph, article.slug).not.toMatch(/[{}<>]/);
        // The same number of paragraphs in every language.
        expect(article.body.length, article.slug).toBe(articlesIn("de").find((entry) => entry.slug === article.slug)?.body.length);
      }
    });

    it(`${locale}: while no page is counted, the statistics article says so first, and the QR count is left out`, () => {
      const find = (list: SearchableArticle[], slug: string) => list.find((article) => article.slug === slug);
      const [on, off] = [articlesIn(locale, true), articlesIn(locale, false)];
      expect(find(off, "statistik")?.body.length).toBe((find(on, "statistik")?.body.length ?? 0) + 1);
      expect(find(off, "statistik")?.summary).not.toBe(find(on, "statistik")?.summary);
      expect(find(on, "teilen")?.body.length).toBe((find(off, "teilen")?.body.length ?? 0) + 1);
      for (const article of off) for (const paragraph of [article.summary, ...article.body]) expect(paragraph, article.slug).not.toMatch(/[{}<>]/);
    });
  }

  it("lists an article that follows a switch (`requires`) only while that switch is on (PLAN I-19)", () => {
    const article: HelpArticle = { slug: "beispiel", group: "page", requires: "payments" };
    expect(articleListed(article, {})).toBe(false);
    expect(articleListed(article, { payments: false, statistics: true })).toBe(false);
    expect(articleListed(article, { payments: true })).toBe(true);
    // An article without a switch is always listed.
    for (const entry of HELP_ARTICLES) expect(articleListed(entry, {}), entry.slug).toBe(!("requires" in entry));
  });

  it("lists the manual publishing article only where the build has manual publishing (ADR 0098)", () => {
    const article = HELP_ARTICLES.find((entry) => entry.slug === "veroeffentlichen");
    expect(article).toEqual({ slug: "veroeffentlichen", group: "page", requires: "publishing" });
    for (const locale of ["de", "en", "ar"] as const) {
      const slugs = (publishing: boolean) => articlesIn(locale, true, publishing).map((entry) => entry.slug);
      expect(slugs(true), locale).toContain("veroeffentlichen");
      expect(slugs(false), locale).not.toContain("veroeffentlichen");
      expect(slugs(false), locale).toEqual(slugs(true).filter((slug) => slug !== "veroeffentlichen"));
    }
    // Found by its words only while it is listed.
    expect(matchArticles(articlesIn("de", true, true), "verwerfen").map((entry) => entry.slug)).toEqual(["veroeffentlichen"]);
    expect(matchArticles(articlesIn("de", true, false), "verwerfen")).toEqual([]);
    expect(matchArticles(articlesIn("en", true, true), "discard").map((entry) => entry.slug)).toEqual(["veroeffentlichen"]);
    expect(matchArticles(articlesIn("ar", true, true), "تجاهل التغييرات").map((entry) => entry.slug)).toEqual(["veroeffentlichen"]);
  });

  it("lists the group Buchungen only where bookings are live, and the reminders article only while they are sent (ADR 0110 §12, §16)", () => {
    const booking = HELP_ARTICLES.filter((entry) => entry.group === "bookings");
    expect(booking.map((entry) => entry.slug)).toEqual(["buchungen-einrichten", "buchungszeiten", "zeitzonen", "termin-buchen", "buchungen-aendern", "erinnerungen", "kalender", "buchungsdaten"]);
    for (const entry of booking) expect(entry.requires, entry.slug).toBe(entry.slug === "erinnerungen" ? "bookingReminders" : "bookings");
    const listed = (bookings: boolean, bookingReminders = bookings) => HELP_ARTICLES.filter((entry) => articleListed(entry, { statistics: true, publishing: true, bookings, bookingReminders }));
    expect(listedGroups(listed(true))).toEqual([...HELP_GROUPS]);
    // Off: the four groups and sixteen articles of the page, in the same order.
    expect(listedGroups(listed(false))).toEqual(["start", "page", "share", "account"]);
    expect(listed(false)).toEqual(HELP_ARTICLES.filter((entry) => entry.group !== "bookings"));
    expect(listed(false)).toHaveLength(16);
    expect(listed(true).filter((entry) => !listed(true, false).includes(entry)).map((entry) => entry.slug)).toEqual(["erinnerungen"]);
  });

  /** An article's paragraphs as one text. */
  const bodyOf = (locale: Locale, slug: string) => articlesIn(locale).find((entry) => entry.slug === slug)?.body.join(" ") ?? "";

  it("quotes in the booking articles only words the booking screens really show", () => {
    const quoted = { de: /„([^“]+)“/g, en: /“([^”]+)”/g, ar: /«([^»]+)»/g };
    for (const locale of ["de", "en", "ar"] as const) {
      const shown = new Set<string>();
      const walk = (node: unknown): void => {
        if (typeof node === "string") shown.add(node.replace(/<\/?bdi>/g, ""));
        else if (typeof node === "object" && node !== null) Object.values(node).forEach(walk);
      };
      // "Vertrag widerrufen" has the same words wherever a contract is withdrawn from (ADR 0143).
      walk([FILES[locale].app.bookings, FILES[locale].app.nav.bookings, FILES[locale].booking, FILES[locale].legal.nav.withdraw]);
      // "Frei" in the calendar article is the calendar app's word, not ours.
      for (const { slug } of HELP_ARTICLES.filter((entry) => entry.group === "bookings" && entry.slug !== "kalender")) {
        const words = [...bodyOf(locale, slug).matchAll(quoted[locale])].map((match) => match[1] ?? "");
        for (const word of words) expect(shown.has(word), `${locale}, ${slug}: ${word}`).toBe(true);
        expect(words.length, `${locale}, ${slug}`).toBeGreaterThan(0);
      }
    }
  });

  it("names in the booking articles the numbers the code has", () => {
    const { requestHours, purgeClosedDays, purgeProofMonths, withdrawDays, maxCalendars } = BOOKING_LIMITS;
    for (const locale of ["de", "en", "ar"] as const) {
      const holds = (slug: string, ...numbers: number[]) => {
        for (const number of numbers) expect(bodyOf(locale, slug), `${locale}, ${slug}`).toMatch(new RegExp(`(^|\\D)${String(number)}(\\D|$)`));
      };
      // 5 to 480 minutes and 30, 90 or 365 days: `minutes_range` and `retention_days_known` in 20261220100000_bookings.sql.
      holds("buchungen-einrichten", 5, 480, requestHours, withdrawDays);
      holds("buchungen-aendern", withdrawDays);
      holds("buchungsdaten", 30, 90, 365, purgeClosedDays, purgeProofMonths);
      holds("erinnerungen", REMINDER_PRESETS[0] ?? 0, REMINDER_MAX / 1440);
    }
    // The first reminder is a day before (reminder_minutes defaults to {1440}); the select calls it that, never 24 hours.
    expect([spanText("de", 1440), spanText("en", 1440), spanText("ar", 1440)]).toEqual(["1 Tag", "1 day", "يوم"]);
    for (const [locale, words] of [["de", "einen Tag vorher"], ["en", "one day before"], ["ar", "بيوم واحد"]] as const) expect(bodyOf(locale, "erinnerungen"), locale).toContain(words);
    // /funktionen says "drei", "three" and "ثلاثة".
    expect(maxCalendars).toBe(3);
  });

  it("promises in the booking articles only what the code does", () => {
    const says = (slug: string, words: Record<Locale, string>) => {
      for (const locale of ["de", "en", "ar"] as const) expect(bodyOf(locale, slug), `${locale}, ${slug}`).toContain(words[locale]);
    };
    // Without a state nothing is closed, not even on a nationwide holiday: the article asks for the state first.
    expect(holidaysBetween(null, "2027-01-01", "2027-12-31")).toEqual([]);
    expect(holidaysBetween("DE-HH", "2027-01-01", "2027-12-31").length).toBeGreaterThan(8);
    says("buchungszeiten", { de: "wähle auch dein Bundesland: Dann ist an seinen Feiertagen geschlossen", en: "choose your German state too: you are then closed on its public holidays", ar: "فاختر ولايتك أيضًا: عندها يكون الحجز مغلقًا في عطلاتها الرسمية" });
    // date-times.tsx offers the switch to the visitor's own zone for video and phone only.
    says("zeitzonen", { de: "Bei Video und Telefon kann sie mit „In meiner Zeitzone anzeigen“", en: "For video and phone appointments they can switch", ar: "وفي مواعيد الفيديو والهاتف" });
    // my_bookings_state's reasons: the question has to be answered as well, not only the agreement accepted.
    says("buchungen-einrichten", { de: "die Frage nach Gesundheit und Schweigepflicht beantwortet", en: "answered the question about health and professional secrecy", ar: "وأجبت عن سؤال الصحة والسر المهني" });
    // booking_notify_cancelled: a deleted account's cancellation goes to those whose appointment had an e-mail before, never to an entry made by hand without one.
    says("buchungsdaten", { de: "schreibt allen, die zu ihrem Termin schon eine E-\u2060Mail bekommen haben. Allen anderen", en: "writes to everyone who already got an email about theirs. Please", ar: "ويكتب إلى كل من وصلته رسالة بشأن موعده. أما البقية" });
    // Datenschutz, "Wie lange Ihre Angaben bleiben": the e-mail service keeps an address, a subject and times past the period.
    says("buchungsdaten", { de: "bewahrt Adresse, Betreff und Sendezeiten der E-\u2060Mails länger auf", en: "keeps the address, subject and sending times of the emails longer", ar: "بعناوين الرسائل ومواضيعها وأوقات إرسالها مدة أطول" });
  });

  it("says of a paid appointment what the withdrawal means, found by its word (ADR 0143)", () => {
    for (const [locale, word] of [["de", "Widerruf"], ["en", "withdrawal"], ["ar", "الانسحاب"]] as const) {
      expect(matchArticles(articlesIn(locale), word).map((entry) => entry.slug), locale).toContain("buchungen-aendern");
      // The two ways it can be paid for are gone with the prices that were not fixed.
      expect(bodyOf(locale, "buchungen-einrichten"), locale).not.toMatch(/Ab-Preis|auf Anfrage|starting price|on request|عند الطلب/);
    }
    const says = (slug: string, words: Record<Locale, string>) => {
      for (const locale of ["de", "en", "ar"] as const) expect(bodyOf(locale, slug), `${locale}, ${slug}`).toContain(words[locale]);
    };
    // my_bookings_state's reasons `phone` and `payment`.
    says("buchungen-einrichten", { de: "im Impressum auch eine Telefonnummer, und unter Optionen › Texte steht, wie man bezahlen kann", en: "also needs a phone number, and Options › Texts says how people can pay", ar: "إلى رقم هاتف أيضًا" });
    // § 357a BGB leaves no room for one before the appointment, and the row on Übersicht waits until it is marked.
    says("buchungen-aendern", { de: "Eine Absagegebühr darfst du dafür nicht verlangen", en: "You may not charge a cancellation fee for it", ar: "ولا يحق لك طلب رسوم إلغاء عنه" });
    // booking_agreements and booking_withdrawals outlive the booking, and "Angaben löschen" too.
    says("buchungsdaten", { de: "bleiben 13 Monate", en: "stay for 13 months", ar: "13 شهرًا" });
  });

  it("lists the article about bookings and the own calendar only where bookings are live (ADR 0110 §13, plan B7)", () => {
    const article = HELP_ARTICLES.find((entry) => entry.slug === "kalender");
    expect(article).toEqual({ slug: "kalender", group: "bookings", requires: "bookings" });
    for (const locale of ["de", "en", "ar"] as const) {
      const listed = (bookings: boolean) => articlesIn(locale, true, true, true, bookings);
      expect(listed(true).find((entry) => entry.slug === "kalender")?.body, locale).toHaveLength(5);
      expect(listed(false).map((entry) => entry.slug), locale).not.toContain("kalender");
      // Found by its words only while it is listed.
      expect(matchArticles(listed(true), "iCal").map((entry) => entry.slug), locale).toEqual(["kalender"]);
      expect(matchArticles(listed(false), "iCal"), locale).toEqual([]);
    }
    // It says what stays out of the calendar, how often a calendar is read, and when an e-mail comes.
    const body = articlesIn("de").find((entry) => entry.slug === "kalender")?.body.join(" ") ?? "";
    for (const words of ["ohne E-\u2060Mail-Adressen, Telefonnummern oder Anschriften", "alle 15 Minuten", "länger als 30 Minuten", "Nach 6 Stunden"]) expect(body).toContain(words);
  });

  it("says in the manual publishing article what always applies at once, and that it is in every plan", () => {
    const body = (locale: "de" | "en" | "ar") => articlesIn(locale).find((entry) => entry.slug === "veroeffentlichen")?.body.join(" ") ?? "";
    expect(body("de")).toContain("„Manuell veröffentlichen“");
    expect(body("de")).toContain("in jedem Plan");
    expect(body("en")).toContain("every plan");
    expect(body("ar")).toContain("كل الخطط");
    // The interface's words: never "Entwurf"/"draft", which mean AI drafts.
    for (const locale of ["de", "en", "ar"] as const) expect(body(locale), locale).not.toMatch(/Entwurf|Entwürfe|draft|مسودة/i);
  });

  it("puts the QR count right after the two paragraphs about QR codes, only while pages are counted", () => {
    const teilen = HELP_ARTICLES.find((article) => article.slug === "teilen");
    if (!teilen) throw new Error("no teilen article");
    const body = (index: number) => `help.articles.teilen.body.${String(index)}`;
    for (const tourDates of [true, false]) {
      expect(articleKeys(teilen, 5, { statistics: true, tourDates, bookings: false }).body).toEqual([body(0), body(1), body(2), body(3), "help.articles.teilen.counting", body(4)]);
      expect(articleKeys(teilen, 5, { statistics: false, tourDates, bookings: false }).body).toEqual([body(0), body(1), body(2), body(3), body(4)]);
    }
  });

  it("puts the Ticketmaster paragraph right after the one on past dates, only while tour dates run (ADR 0104, PLAN I-19)", () => {
    const bloecke = HELP_ARTICLES.find((article) => article.slug === "bloecke");
    if (!bloecke) throw new Error("no bloecke article");
    expect(bloecke).toEqual({ slug: "bloecke", group: "page", related: "/funktionen", tourDates: { after: 4 } });
    const count = de.help.articles.bloecke.body.length;
    const own = Array.from({ length: count }, (_, index) => `help.articles.bloecke.body.${String(index)}`);
    for (const statistics of [true, false]) {
      const off = articleKeys(bloecke, count, { statistics, tourDates: false, bookings: true });
      expect(off.body).toEqual(own);
      expect(off.body.some((key) => key.endsWith(".tourDates"))).toBe(false);
      const on = articleKeys(bloecke, count, { statistics, tourDates: true, bookings: true });
      expect(on.body).toEqual([...own.slice(0, 5), "help.articles.bloecke.tourDates", ...own.slice(5)]);
      expect(on.body.indexOf("help.articles.bloecke.tourDates")).toBe(on.body.indexOf("help.articles.bloecke.body.4") + 1);
      expect(on.summary).toBe(off.summary);
    }
    // No other article follows the switch.
    for (const article of HELP_ARTICLES.filter((entry) => entry.slug !== "bloecke")) {
      expect(articleKeys(article, 3, { statistics: true, tourDates: true, bookings: true }), article.slug).toEqual(articleKeys(article, 3, { statistics: true, tourDates: false, bookings: true }));
    }
    // Both switched paragraphs of one article at the same place: the counting one first, then tour dates.
    const both: HelpArticle = { slug: "beispiel", group: "page", counting: { after: 1 }, tourDates: { after: 1 } };
    expect(articleKeys(both, 3, { statistics: true, tourDates: true, bookings: true }).body).toEqual([
      "help.articles.beispiel.body.0",
      "help.articles.beispiel.body.1",
      "help.articles.beispiel.counting",
      "help.articles.beispiel.tourDates",
      "help.articles.beispiel.body.2",
    ]);
    const apart: HelpArticle = { slug: "beispiel", group: "page", counting: { after: 1 }, tourDates: { after: 0 } };
    expect(articleKeys(apart, 3, { statistics: true, tourDates: true, bookings: true }).body).toEqual([
      "help.articles.beispiel.body.0",
      "help.articles.beispiel.tourDates",
      "help.articles.beispiel.body.1",
      "help.articles.beispiel.counting",
      "help.articles.beispiel.body.2",
    ]);
  });

  it("tells creators to connect Ticketmaster only while tour dates run, in every language, with the name in <bdi>", () => {
    for (const locale of ["de", "en", "ar"] as const) {
      const bloecke = (tourDates: boolean) => articlesIn(locale, true, true, tourDates).find((entry) => entry.slug === "bloecke");
      const [on, off] = [bloecke(true), bloecke(false)];
      expect(on?.body.length, locale).toBe((off?.body.length ?? 0) + 1);
      expect(on?.body[5], locale).toContain("Ticketmaster");
      expect(off?.body.join(" "), locale).not.toContain("Ticketmaster");
      // Found by the name only while the paragraph shows.
      expect(matchArticles(articlesIn(locale, true, true, true), "Ticketmaster").map((entry) => entry.slug), locale).toEqual(["bloecke"]);
      expect(matchArticles(articlesIn(locale, true, true, false), "Ticketmaster"), locale).toEqual([]);
      const raw = FILES[locale].help.articles.bloecke.tourDates;
      expect(raw, locale).toContain("<bdi>Ticketmaster</bdi>");
      expect(raw.replace(/<bdi>Ticketmaster<\/bdi>/g, ""), locale).not.toContain("Ticketmaster");
    }
  });

  it("says what of the bookings the data export holds, right after the export, only while bookings are live (ADR 0110 §17)", () => {
    const [own, more] = ["help.articles.konto-loeschen.body.0", "help.articles.konto-loeschen.bookings"];
    for (const article of HELP_ARTICLES) {
      const [on, off] = [true, false].map((bookings) => articleKeys(article, 3, { statistics: true, tourDates: true, bookings }).body);
      if (article.slug === "konto-loeschen") expect(on).toEqual([own, more, ...(off ?? []).slice(1)]);
      else expect(on, article.slug).toEqual(off);
    }
    const words = { de: ["Buchungen", "AVV", "geheime Adresse"], en: ["bookings", "data processing agreement", "secret address"], ar: ["حجوزاتك", "اتفاقية معالجة البيانات", "العنوان السري"] } as const;
    for (const locale of ["de", "en", "ar"] as const) {
      const body = (bookings: boolean) => articlesIn(locale, true, true, true, bookings).find((entry) => entry.slug === "konto-loeschen")?.body ?? [];
      for (const word of words[locale]) {
        expect(body(true)[1], locale).toContain(word);
        expect(body(false).join(" "), locale).not.toContain(word);
      }
    }
  });

  it("introduces the code a page shows on computers before the count names it (ADR 0101), in every language", () => {
    const computers = { de: "Computern", en: "computers", ar: "الكمبيوتر" } as const;
    for (const locale of ["de", "en", "ar"] as const) {
      const paragraphs = articlesIn(locale, true).find((article) => article.slug === "teilen")?.body ?? [];
      // The paragraph about the box, then the count that names it; nothing before them speaks of computers.
      expect(paragraphs.flatMap((text, index) => (text.includes(computers[locale]) ? [index] : [])), locale).toEqual([3, 4]);
    }
  });

  it("names the numbers the code sets: address length, welcome steps, pictures per project, statistics ranges, block caps", () => {
    const find = (slug: string) => articlesIn("de").find((article) => article.slug === slug);
    expect(find("seitenadresse")?.body[0]).toContain(`${String(SITE_NUMBERS.min)} bis ${String(SITE_NUMBERS.max)} Zeichen`);
    expect(find("willkommen")?.summary).toContain(`${String(SITE_NUMBERS.steps)} kurze Schritte`);
    expect(find("willkommen")?.summary).toContain(`bei Portfolios ${String(SITE_NUMBERS.portfolioSteps)}`);
    expect(find("projekte")?.body[0]).toContain(`bis zu ${String(SITE_NUMBERS.pictures)} Bilder`);
    expect(find("statistik")?.body[0]).toContain(`${String(SITE_NUMBERS.week)}, ${String(SITE_NUMBERS.month)} oder ${String(SITE_NUMBERS.quarter)} Tage`);
    // A gallery's and an events block's caps, and the dates a page shows before its fold (ADR 0096).
    expect(find("bloecke")?.body[2]).toContain(`bis zu ${String(SITE_NUMBERS.galleryPhotos)} Fotos`);
    expect(find("bloecke")?.body[3]).toContain(`bis zu ${String(SITE_NUMBERS.eventDates)} Termine`);
    expect(find("bloecke")?.body[3]).toContain(`die ersten ${String(SITE_NUMBERS.datesShown)}`);
    const ar = articlesIn("ar").find((article) => article.slug === "bloecke");
    expect(ar?.body[2]).toContain(`${String(SITE_NUMBERS.galleryPhotos)} صورة`);
    expect(ar?.body[3]).toContain(`${String(SITE_NUMBERS.eventDates)} موعد`);
    expect(ar?.body[3]).toContain(`أول ${String(SITE_NUMBERS.datesShown)} مواعيد`);
  });
});

describe("help search", () => {
  const slugs = (list: SearchableArticle[]) => list.map((article) => article.slug);

  it("keeps every article for an empty query", () => {
    expect(slugs(matchArticles(articlesIn("de"), "  "))).toEqual([...HELP_SLUGS]);
  });

  // A word that only the body of one article holds, in each language.
  it("finds an article by a word in its body, in German", () => {
    const found = matchArticles(articlesIn("de"), "Prüfwert");
    expect(slugs(found)).toEqual(["statistik"]);
    expect(articlesIn("de").find((article) => article.slug === "statistik")?.title).not.toMatch(/Prüfwert/);
  });

  it("finds an article by a word in its body, in English", () => {
    expect(slugs(matchArticles(articlesIn("en"), "prefetches"))).toEqual(["statistik"]);
  });

  it("finds an article by a word in its body, in Arabic, with or without vowel marks and hamza", () => {
    const arabic = articlesIn("ar");
    expect(slugs(matchArticles(arabic, "قيمة تحقق"))).toEqual(["statistik"]);
    // "الرسائل غير المرغوب فيها" (the spam folder) is in the sign-up article's body only.
    expect(slugs(matchArticles(arabic, "المرغوب"))).toEqual(["registrieren"]);
    // Typed with an alef without hamza and with vowel marks, it still finds "إحصاءات".
    expect(slugs(matchArticles(arabic, "احصاءات")).length).toBeGreaterThan(0);
    expect(slugs(matchArticles(arabic, "الإِحْصَاءَات"))).toEqual(slugs(matchArticles(arabic, "الإحصاءات")));
  });

  it("puts articles whose title holds every word first", () => {
    const found = slugs(matchArticles(articlesIn("de"), "Konto"));
    expect(found[0]).toBe("konto-loeschen");
    expect(found.length).toBeGreaterThan(1);
  });

  it("finds umlauts however they are typed", () => {
    expect(helpFold("löschen")).toBe(helpFold("loeschen"));
    expect(slugs(matchArticles(articlesIn("de"), "loeschen"))).toContain("konto-loeschen");
    expect(slugs(matchArticles(articlesIn("de"), "LÖSCHEN"))).toContain("konto-loeschen");
  });

  // What people type first (review of D3, S5): the article answers it in other words.
  it("finds an article by what people call it, though the article never says the word", () => {
    const asked: Record<Locale, Partial<Record<string, readonly string[]>>> = {
      de: { kosten: ["Preis", "Preise", "kündigen", "Kündigung", "kuendigen", "Abo"], willkommen: ["umziehen", "Linktree"], registrieren: ["einloggen", "Passwort vergessen"], app: ["installieren"], "konto-loeschen": ["Account löschen"] },
      en: { kosten: ["price", "pricing", "cancel", "subscription"], willkommen: ["Linktree", "switch"], registrieren: ["log in", "forgot password"], "konto-loeschen": ["cancel account"] },
      ar: { kosten: ["السعر", "الأسعار", "التكلفة", "إلغاء", "إلغاء الاشتراك"], willkommen: ["لينكتري"], registrieren: ["كلمة المرور", "كلمة السر"], bloecke: ["واتساب"], "konto-loeschen": ["إلغاء الحساب"] },
    };
    for (const locale of ["de", "en", "ar"] as const)
      for (const [slug, queries] of Object.entries(asked[locale]))
        for (const query of queries ?? []) expect(slugs(matchArticles(articlesIn(locale), query)), `${locale}: ${query}`).toContain(slug);
  });

  it("finds a word that is held together by a word joiner", () => {
    expect(helpFold("E-\u2060Mail")).toBe(helpFold("E-Mail"));
  });

  it("needs every word, and finds nothing for words no article holds (the empty state)", () => {
    expect(matchArticles(articlesIn("de"), "Statistik Quittung")).toEqual([]);
    expect(matchArticles(articlesIn("en"), "xylophone")).toEqual([]);
    expect(matchArticles(articlesIn("ar"), "زرافة")).toEqual([]);
  });

  it("splits words at the punctuation of three languages", () => {
    expect(queryWords("Statistik, Adresse")).toEqual(["statistik", "adresse"]);
    expect(queryWords("الإحصاءات، الرابط؟")).toEqual(["الاحصاءات", "الرابط"]);
    expect(queryWords("„Konto“")).toEqual(["konto"]);
  });
});
