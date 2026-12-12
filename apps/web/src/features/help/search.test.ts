import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import { SITE_NUMBERS } from "@/features/marketing/pages/numbers";
import { plainTags } from "@/features/marketing/pages/text";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { articleKeys, articleListed, HELP_ARTICLES, HELP_GROUPS, HELP_SLUGS, helpHref, isHelpSlug, type HelpArticle } from "./articles";
import { helpFold, matchArticles, queryWords, type SearchableArticle } from "./search";

/**
 * The help articles as data (stable slugs, every article in three languages) and their search, read
 * as the help page reads them: the words of each article with the `<bdi>` markup taken out, the numbers
 * from code (SITE_NUMBERS), as a build that counts pages (`statistics`) or not, and runs tour dates from
 * Ticketmaster (`tourDates`) or not. A message that does not format (a missing number, a broken tag) fails
 * here instead of showing its key.
 */
const FILES = { de, en, ar } as const;
type Locale = keyof typeof FILES;

function articlesIn(locale: Locale, statistics = true, publishing = true, tourDates = true, assistants = true): SearchableArticle[] {
  const t = createTranslator({
    locale,
    messages: FILES[locale],
    onError: (error) => {
      throw error;
    },
  });
  const plain = (key: string) => t.markup(key as never, { ...SITE_NUMBERS, ...plainTags } as never);
  // As the help page lists them: an article that follows a switch (`requires`) shows only while it is on.
  return HELP_ARTICLES.filter((article) => articleListed(article, { statistics, publishing, assistants })).map((article) => {
    const base = `help.articles.${article.slug}`;
    const { summary, body } = articleKeys(article, (t.raw(`${base}.body` as never) as string[]).length, { statistics, tourDates });
    return { slug: article.slug, title: plain(`${base}.title`), summary: plain(summary), body: body.map(plain) };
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
      "bloecke",
      "projekte",
      "vorlagen",
      "design",
      "veroeffentlichen",
      "sprachen",
      "teilen",
      "statistik",
      "datenschutz-seite",
      "impressum",
      "konto-loeschen",
      "ki-assistenten",
    ]);
    for (const slug of HELP_SLUGS) expect(slug).toMatch(/^[a-z][a-z-]*$/);
    expect(isHelpSlug("statistik")).toBe(true);
    expect(isHelpSlug("nope")).toBe(false);
    expect(helpHref("ar", "statistik")).toBe("/ar/hilfe#statistik");
    expect(helpHref("de")).toBe("/de/hilfe");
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
        expect(article.body.length, article.slug).toBeGreaterThan(0);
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
      expect(articleKeys(teilen, 5, { statistics: true, tourDates }).body).toEqual([body(0), body(1), body(2), body(3), "help.articles.teilen.counting", body(4)]);
      expect(articleKeys(teilen, 5, { statistics: false, tourDates }).body).toEqual([body(0), body(1), body(2), body(3), body(4)]);
    }
  });

  it("puts the Ticketmaster paragraph right after the one on past dates, only while tour dates run (ADR 0104, PLAN I-19)", () => {
    const bloecke = HELP_ARTICLES.find((article) => article.slug === "bloecke");
    if (!bloecke) throw new Error("no bloecke article");
    expect(bloecke).toEqual({ slug: "bloecke", group: "page", related: "/funktionen", tourDates: { after: 4 } });
    const count = de.help.articles.bloecke.body.length;
    const own = Array.from({ length: count }, (_, index) => `help.articles.bloecke.body.${String(index)}`);
    for (const statistics of [true, false]) {
      const off = articleKeys(bloecke, count, { statistics, tourDates: false });
      expect(off.body).toEqual(own);
      expect(off.body.some((key) => key.endsWith(".tourDates"))).toBe(false);
      const on = articleKeys(bloecke, count, { statistics, tourDates: true });
      expect(on.body).toEqual([...own.slice(0, 5), "help.articles.bloecke.tourDates", ...own.slice(5)]);
      expect(on.body.indexOf("help.articles.bloecke.tourDates")).toBe(on.body.indexOf("help.articles.bloecke.body.4") + 1);
      expect(on.summary).toBe(off.summary);
    }
    // No other article follows the switch.
    for (const article of HELP_ARTICLES.filter((entry) => entry.slug !== "bloecke")) {
      expect(articleKeys(article, 3, { statistics: true, tourDates: true }), article.slug).toEqual(articleKeys(article, 3, { statistics: true, tourDates: false }));
    }
    // Both switched paragraphs of one article at the same place: the counting one first, then tour dates.
    const both: HelpArticle = { slug: "beispiel", group: "page", counting: { after: 1 }, tourDates: { after: 1 } };
    expect(articleKeys(both, 3, { statistics: true, tourDates: true }).body).toEqual([
      "help.articles.beispiel.body.0",
      "help.articles.beispiel.body.1",
      "help.articles.beispiel.counting",
      "help.articles.beispiel.tourDates",
      "help.articles.beispiel.body.2",
    ]);
    const apart: HelpArticle = { slug: "beispiel", group: "page", counting: { after: 1 }, tourDates: { after: 0 } };
    expect(articleKeys(apart, 3, { statistics: true, tourDates: true }).body).toEqual([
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

  it("lists the AI assistants article only where creators can connect one (ADR 0126), with every Latin name in <bdi> in Arabic", () => {
    const article = HELP_ARTICLES.find((entry) => entry.slug === "ki-assistenten");
    expect(article).toEqual({ slug: "ki-assistenten", group: "page", requires: "assistants" });
    for (const locale of ["de", "en", "ar"] as const) {
      const listed = (assistants: boolean) => articlesIn(locale, true, true, true, assistants).map((entry) => entry.slug);
      expect(listed(true), locale).toContain("ki-assistenten");
      expect(listed(false), locale).toEqual(listed(true).filter((slug) => slug !== "ki-assistenten"));
      // Found by the protocol's name only while it is listed.
      expect(matchArticles(articlesIn(locale), "MCP").map((entry) => entry.slug), locale).toEqual(["ki-assistenten"]);
      expect(matchArticles(articlesIn(locale, true, true, true, false), "MCP"), locale).toEqual([]);
    }
    const raw = FILES.ar.help.articles["ki-assistenten"];
    for (const text of [raw.title, raw.summary, ...raw.body]) expect(text.replace(/<bdi>[^<]*<\/bdi>/g, ""), text).not.toMatch(/[A-Za-z]/);
    // The approval rule, in so many words.
    expect(FILES.de.help.articles["ki-assistenten"].body.join(" ")).toContain("Live geht nichts, bevor du übernimmst");
    expect(FILES.en.help.articles["ki-assistenten"].body.join(" ")).toContain("Nothing goes live before you apply it");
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
