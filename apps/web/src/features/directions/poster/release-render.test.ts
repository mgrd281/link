import type { Block, BlockOf, Page } from "@linkyo/blocks";
import { resolveCreatorTheme, TEMPLATE_IDS } from "@linkyo/tokens/creator";
import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { GalleryRenderer } from "../gallery/renderer";
import { StageRenderer } from "../stage/renderer";
import { PosterRenderer } from "./renderer";

/*
 * A release's countdown as a creator page draws it (ADR 0099), in all three shapes a release takes: the highlighted
 * card's caption, the short list's third line and the rail card's line under its subtitle. Rendered to HTML in Node
 * with the whole catalogue, as markup-golden.test.ts does, at a fixed instant: 2 February 2027, 10:00 in Berlin.
 */

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/",
}));
vi.mock("./store-badges", () => ({
  hasBadges: () => false,
  StoreBadges: () => null,
}));

type Locale = "de" | "en" | "ar";
const MESSAGES = { de, en, ar };
const LOCALES = ["de", "en", "ar"] as const;
const NOW = new Date("2027-02-02T09:00:00Z");

/** Three days ahead, tomorrow, and long out (the samples' kind of date). */
const IN_3_DAYS = "2027-02-05";
const TOMORROW = "2027-02-03";
const PAST = "2026-10-01";

type Template = (typeof TEMPLATE_IDS)[number];

const html = (page: Page, locale: Locale, template: Template = "nocturne"): string =>
  renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale,
      messages: MESSAGES[locale],
      timeZone: "Europe/Berlin",
      now: NOW,
      children: createElement(PosterRenderer, { page, theme: resolveCreatorTheme({ template }, { rtlScript: locale === "ar" }), now: NOW }),
    }),
  );

const release = (id: string, extra: Partial<BlockOf<"music">> = {}): BlockOf<"music"> => ({
  id,
  type: "music",
  visible: true,
  highlight: false,
  title: "Mitternachtsblau",
  artist: "Nela Voss",
  kind: "single",
  cover: { src: "sample:short-1", alt: "" },
  links: [
    { platform: "spotify", url: `https://open.spotify.com/album/${id}` },
    { platform: "applemusic", url: `https://music.apple.com/album/${id}` },
    { platform: "website", url: `https://example.com/${id}` },
  ],
  ...extra,
});

const page = (locale: Locale, blocks: Block[]): Page => ({
  profile: { username: "nela", displayName: "Nela Voss", bio: "", avatar: { src: "sample:mila-avatar", alt: "" }, verified: false, locale },
  blocks,
});

/** The element that starts at `start` (its "<"), whole: open tag, content and the matching closing tag. */
function elementAt(markup: string, start: number): string {
  const name = /^<([a-z][\w-]*)/i.exec(markup.slice(start))?.[1];
  if (name === undefined) throw new Error(`no element at ${String(start)}`);
  const tags = new RegExp(`<(/?)${name}(?=[\\s/>])[^>]*>`, "gi");
  tags.lastIndex = start;
  let depth = 0;
  for (let tag = tags.exec(markup); tag !== null; tag = tags.exec(markup)) {
    if (tag[0].endsWith("/>")) continue;
    depth += tag[1] === "/" ? -1 : 1;
    if (depth === 0) return markup.slice(start, tag.index + tag[0].length);
  }
  throw new Error(`<${name}> at ${String(start)} is not closed`);
}

/** Every `<name>` element in the markup, whole, in document order. */
const elements = (markup: string, name: string): string[] => [...markup.matchAll(new RegExp(`<${name}(?=[\\s>])`, "gi"))].map((match) => elementAt(markup, match.index));

/** The element that carries a block's mark (renderer.tsx: `data-block="<id>"`). */
function block(markup: string, id: string): string {
  const mark = markup.indexOf(` data-block="${id}"`);
  if (mark < 0) throw new Error(`block ${id} is not on the page`);
  return elementAt(markup, markup.lastIndexOf("<", mark));
}

const decode = (text: string): string => text.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
/** What an element reads as: its text without its tags. */
const text = (markup: string): string => decode(markup.replace(/<[^>]*>/g, ""));
const attribute = (tag: string, name: string): string | undefined => {
  const value = new RegExp(`\\s${name}="([^"]*)"`, "i").exec(tag)?.[1];
  return value === undefined ? undefined : decode(value);
};
const openTag = (element: string): string => /^<[^>]*>/.exec(element)?.[0] ?? "";

/** A release's platform buttons: each link that carries a name of its own, with that name and its visible words. */
const platformLinks = (markup: string): { label: string; visible: string }[] =>
  elements(markup, "a")
    .filter((link) => attribute(openTag(link), "aria-label") !== undefined)
    .map((link) => ({ label: attribute(openTag(link), "aria-label") ?? "", visible: text(link) }));

describe("a release's countdown on its creator page (ADR 0099)", () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  describe("the highlighted release", () => {
    const featured = (extra: Partial<BlockOf<"music">>) => release("next", { highlight: true, releaseDate: IN_3_DAYS, ...extra });

    it("says when it comes out in its caption, inside a <time> for the release day", () => {
      const markup = block(html(page("de", [featured({})]), "de"), "next");
      const caption = elements(markup, "p").find((paragraph) => paragraph.includes("<time"));
      expect(caption).toBeDefined();
      expect(caption).toMatch(/^<p class="[^"]*\btext-creator-accent-text\b[^"]*">Single · <time datetime="2027-02-05" data-release="soon">Erscheint am 5\. Feb\. · noch 3 Tage<\/time><\/p>$/i);
      expect(markup).not.toContain("Jetzt erhältlich");
    });

    it("names its platform buttons for listening, or for pre-saving once the creator says the links lead there", () => {
      const listen = platformLinks(block(html(page("de", [featured({})]), "de"), "next"));
      expect(listen.map((link) => link.label)).toEqual(["Auf Spotify anhören", "Auf Apple Music anhören", "Auf Website anhören"]);
      const presave = platformLinks(block(html(page("de", [featured({ presave: true })]), "de"), "next"));
      expect(presave.map((link) => link.label)).toEqual(["Auf Spotify vorab speichern", "Auf Apple Music vorab speichern", "Auf Website vorab speichern"]);
      // The words on the buttons stay the platforms' names.
      expect(presave.map((link) => link.visible)).toEqual(["Spotify", "Apple Music", "Website"]);
    });

    for (const locale of LOCALES) {
      it(`${locale}: every platform button's name contains the words it shows (WCAG 2.5.3), pre-save or not`, () => {
        for (const presave of [false, true]) {
          const links = platformLinks(block(html(page(locale, [featured({ presave })]), locale), "next"));
          expect(links).toHaveLength(3);
          for (const link of links) {
            expect(link.visible.length, link.label).toBeGreaterThan(0);
            expect(link.label, `${locale}, presave ${String(presave)}`).toContain(link.visible);
          }
        }
      });
    }

    it("on release day reads 'Ab heute erhältlich', and its buttons are for listening even with the switch on", () => {
      const markup = block(html(page("de", [featured({ releaseDate: "2027-02-02", presave: true })]), "de"), "next");
      expect(markup).toMatch(/<time datetime="2027-02-02" data-release="today">Ab heute erhältlich<\/time>/i);
      expect(platformLinks(markup).map((link) => link.label)).toEqual(["Auf Spotify anhören", "Auf Apple Music anhören", "Auf Website anhören"]);
      expect(text(markup)).not.toContain("vorab speichern");
    });

    for (const locale of LOCALES) {
      it(`${locale}: says over its buttons, for everyone to read, that they are for pre-saving while that is active`, () => {
        const said = MESSAGES[locale].creator.release.choosePresave;
        // The card's paragraphs: caption, artist and, while pre-save is active, the line over the buttons.
        const lines = (music: BlockOf<"music">) => elements(block(html(page(locale, [music]), locale), "next"), "p").map(text);
        expect(lines(featured({ presave: true }))).toHaveLength(3);
        expect(lines(featured({ presave: true })).at(-1)).toBe(said);
        // Switched off, released or undated: no such line, the buttons stand alone as before this feature.
        const undated = release("next", { highlight: true, presave: true });
        for (const music of [featured({}), featured({ presave: false }), featured({ releaseDate: PAST, presave: true }), undated]) {
          expect(lines(music), JSON.stringify(music)).toHaveLength(2);
          expect(lines(music), JSON.stringify(music)).not.toContain(said);
        }
      });
    }

    it("puts the pre-save line right before its buttons, in the muted text of the short list's line", () => {
      const markup = block(html(page("de", [featured({ presave: true })]), "de"), "next");
      expect(markup).toMatch(/<p class="text-small text-creator-fg-muted">Wo möchtest du vorab speichern\?<\/p><ul class="[^"]*">/);
    });
  });

  describe("two releases in a short list", () => {
    const stack = (presave: boolean) => html(page("de", [release("soon", { releaseDate: TOMORROW, presave }), release("old", { releaseDate: PAST, presave })]), "de");

    it("the one due tomorrow says so on a third line inside its <summary>; the released one has no <time>", () => {
      const markup = stack(false);
      const summaries = elements(block(markup, "soon"), "summary");
      expect(summaries).toHaveLength(1);
      const summary = summaries[0] ?? "";
      expect(summary).toMatch(/<time datetime="2027-02-03" data-release="tomorrow" class="[^"]*">Erscheint morgen<\/time>/i);
      // Its own line after the title and "{artist} · {kind}", in the text column.
      expect(text(summary)).toBe("MitternachtsblauNela Voss · SingleErscheint morgen");
      expect(block(markup, "old")).not.toContain("<time");
    });

    it("opens on 'Wo möchtest du hören?', or 'Wo möchtest du vorab speichern?' while pre-save is active", () => {
      const caption = (markup: string) => elements(markup, "p").map(text);
      expect(caption(block(stack(false), "soon"))).toEqual(["Wo möchtest du hören?"]);
      expect(caption(block(stack(true), "soon"))).toEqual(["Wo möchtest du vorab speichern?"]);
      expect(platformLinks(block(stack(true), "soon")).map((link) => link.label)).toEqual(["Auf Spotify vorab speichern", "Auf Apple Music vorab speichern", "Auf Website vorab speichern"]);
      // After the release the switch has no effect.
      expect(caption(block(stack(true), "old"))).toEqual(["Wo möchtest du hören?"]);
      expect(platformLinks(block(stack(true), "old")).map((link) => link.label)).toEqual(["Auf Spotify anhören", "Auf Apple Music anhören", "Auf Website anhören"]);
    });
  });

  describe("four releases in a rail", () => {
    const artist = "KOVA & Nela Voss feat. ".padEnd(120, "Orchester der Nacht ").trimEnd().padEnd(120, "x");
    const rail = (locale: Locale) =>
      html(page(locale, [release("one", { releaseDate: PAST }), release("next", { artist, releaseDate: "2027-02-20" }), release("three"), release("four", { releaseDate: PAST, artist })]), locale);

    it("gives the upcoming card's status a line of its own, never inside the subtitle's two-line clamp", () => {
      expect(artist).toHaveLength(120);
      const markup = rail("de");
      expect(markup).toContain('role="region"');
      const card = block(markup, "next");
      expect(card.startsWith("<li")).toBe(true);
      const times = elements(card, "time");
      expect(times).toHaveLength(1);
      expect(times[0]).toMatch(/^<time datetime="2027-02-20" data-release="soon" class="[^"]*">Erscheint am 20\. Feb\. · noch 18 Tage<\/time>$/i);
      const clamped = elements(card, "span").filter((span) => /\bline-clamp-2\b/.test(attribute(openTag(span), "class") ?? ""));
      expect(clamped.map(text)).toEqual(["Mitternachtsblau", `${artist} · Single`]);
      for (const span of clamped) expect(span).not.toContain("<time");
      // Under the subtitle: after it ends, in the card's text column.
      const subtitle = clamped[1] ?? "";
      expect(card.indexOf("<time")).toBeGreaterThanOrEqual(card.indexOf(subtitle) + subtitle.length);
    });

    it("keeps the subtitle as a released card has it", () => {
      const markup = rail("de");
      const subtitle = (id: string) => elements(block(markup, id), "span").filter((span) => /\bline-clamp-2\b/.test(attribute(openTag(span), "class") ?? ""))[1] ?? "";
      expect(subtitle("next")).toBe(subtitle("four"));
      expect(block(markup, "four")).not.toContain("<time");
      expect(block(markup, "three")).not.toContain("<time");
    });

    it("writes the status in English and Arabic too, Arabic with Latin digits", () => {
      expect(text(elements(block(rail("en"), "next"), "time")[0] ?? "")).toBe("Out on Feb 20 · 18 days to go");
      const arabic = text(elements(block(rail("ar"), "next"), "time")[0] ?? "");
      expect(arabic).toBe("الإصدار في 20 فبراير · بعد 18 يومًا");
      expect(arabic).not.toMatch(/[٠-٩]/);
    });
  });

  describe("a page without an upcoming release", () => {
    // Every shape at once: a short list of two, the highlighted card and a rail of four.
    const blocks = (extra: Partial<BlockOf<"music">>): Block[] => [
      release("a", extra),
      release("b", extra),
      release("featured", { highlight: true, ...extra }),
      ...["c", "d", "e", "f"].map((id) => release(id, extra)),
    ];

    for (const locale of LOCALES) {
      it(`${locale}: draws a past date, no date and a past date with the switch on alike, in every template`, () => {
        for (const template of TEMPLATE_IDS) {
          const undated = html(page(locale, blocks({})), locale, template);
          expect(undated).not.toContain("<time datetime");
          expect(undated).not.toContain("data-release");
          expect(html(page(locale, blocks({ releaseDate: PAST })), locale, template), template).toBe(undated);
          expect(html(page(locale, blocks({ releaseDate: PAST, presave: true })), locale, template), template).toBe(undated);
        }
      });
    }

    it("an upcoming release brings no script: as many <script as the undated page", () => {
      const scripts = (markup: string) => markup.match(/<script/g)?.length ?? 0;
      for (const locale of LOCALES) {
        const undated = html(page(locale, blocks({})), locale);
        const upcoming = html(page(locale, blocks({ releaseDate: IN_3_DAYS, presave: true })), locale);
        expect(upcoming).toContain('data-release="soon"');
        expect(scripts(upcoming), locale).toBe(scripts(undated));
      }
    });
  });

  describe("the prototype directions", () => {
    const prototype = (renderer: typeof GalleryRenderer | typeof StageRenderer, locale: Locale, extra: Partial<BlockOf<"music">>) =>
      renderToStaticMarkup(
        createElement(NextIntlClientProvider, {
          locale,
          messages: MESSAGES[locale],
          timeZone: "Europe/Berlin",
          now: NOW,
          children: createElement(renderer, { page: page(locale, [release("next", extra)]), theme: resolveCreatorTheme({ template: "nocturne" }, { rtlScript: locale === "ar" }), now: NOW }),
        }),
      );

    for (const [name, renderer] of [
      ["gallery", GalleryRenderer],
      ["stage", StageRenderer],
    ] as const) {
      it(`${name}: says when an upcoming release comes out where it said "Out now", and is unchanged once it is out`, () => {
        const upcoming = prototype(renderer, "de", { releaseDate: IN_3_DAYS });
        expect(upcoming).toContain("Single · Erscheint am 5. Feb. · noch 3 Tage</p>");
        expect(upcoming).not.toContain("Jetzt erhältlich");
        expect(prototype(renderer, "en", { releaseDate: TOMORROW })).toContain("Single · Out tomorrow</p>");
        const undated = prototype(renderer, "de", {});
        expect(undated).toContain("Single · Jetzt erhältlich</p>");
        expect(prototype(renderer, "de", { releaseDate: PAST, presave: true })).toBe(undated);
      });
    }
  });
});
