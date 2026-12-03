import type { KitMode } from "@linkyo/blocks/media-kit";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { NAV_ANCHORS } from "@/features/app/routes";
import { previewPage } from "@/features/previews/registry";
import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { MediaKitPage } from "./page";
import { paperStyle } from "./paper";
import { sampleKitPage } from "./sample";

/**
 * The media kit's page as the server sends it (ADR 0095): Elijah Buchan's kit in each language and mode, and the
 * fictional sample kit at every limit. Read as markup, the way a brand's browser and a screen reader get it.
 */

type Locale = "de" | "en" | "ar";
const MESSAGES = { de, en, ar };
const LOCALES = ["en", "de", "ar"] as const satisfies readonly Locale[];
const MODES = ["public", "preview", "owner"] as const satisfies readonly KitMode[];
const NOW = new Date("2026-11-30T12:00:00Z");

const H2: Record<Locale, { preview: string[]; owner: string[] }> = {
  en: {
    preview: ["Reach", "Past collaborations", "Selected work", "Work with Elijah Buchan"],
    owner: ["Reach", "Audience", "Past collaborations", "Selected work", "Services", "Work with Elijah Buchan"],
  },
  de: {
    preview: ["Reichweite", "Bisherige Kooperationen", "Ausgewählte Arbeiten", "Zusammenarbeit mit Elijah Buchan"],
    owner: ["Reichweite", "Publikum", "Bisherige Kooperationen", "Ausgewählte Arbeiten", "Leistungen", "Zusammenarbeit mit Elijah Buchan"],
  },
  ar: {
    preview: ["الوصول", "تعاونات سابقة", "أعمال مختارة", "للتعاون مع Elijah Buchan"],
    owner: ["الوصول", "الجمهور", "تعاونات سابقة", "أعمال مختارة", "الخدمات", "للتعاون مع Elijah Buchan"],
  },
};

/** The kit as a routed page draws it, or (owner) as the dashboard's aside does. */
function render(locale: Locale, mode: KitMode, page = previewPage("elijahbuchan", locale, NOW)?.page): string {
  if (!page) throw new Error(`no page in ${locale}`);
  const found = previewPage("elijahbuchan", locale, NOW);
  const config = found?.preview.theme ?? { template: "atelier" as const };
  const theme = resolveCreatorTheme(config, { rtlScript: locale === "ar" });
  const inDashboard = mode === "owner";
  const printAddress = `linkyo.app/${locale}/p/elijahbuchan/media-kit`;
  const element = createElement(MediaKitPage, {
    page,
    theme,
    mode,
    base: `/${locale}/p/elijahbuchan`,
    printAddress: inDashboard ? undefined : printAddress,
    paper: inDashboard ? undefined : paperStyle(config, locale, printAddress),
    verifiedExample: true,
    inDashboard,
    now: NOW,
  });
  return renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], timeZone: "Europe/Berlin", now: NOW, children: element }));
}

/** The opening tag of the first element that carries `marker` (an attribute, e.g. `data-kit-bar`). */
function tagWith(html: string, marker: string): string {
  const match = new RegExp(`<[a-z]+ [^>]*${marker}[^>]*>`).exec(html);
  if (!match) throw new Error(`no element with ${marker}`);
  return match[0];
}
const classOf = (tag: string): string[] => (/ class="([^"]*)"/.exec(tag)?.[1] ?? "").split(/\s+/);

/** Text of an element's markup: tags out, the numbers screen readers skip (`aria-hidden`) out first. */
const text = (markup: string): string =>
  markup
    .replace(/<span aria-hidden="true"[^>]*>(?:<span[^>]*>[^<]*<\/span>|[^<])*<\/span>/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&#x27;/g, "'")
    .trim();

const headings = (html: string, level: 1 | 2 | 3): string[] => [...html.matchAll(new RegExp(`<h${level}[^>]*>(.*?)</h${level}>`, "g"))].map((match) => text(match[1] ?? ""));

describe("the media kit's page", () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  for (const locale of LOCALES) {
    for (const mode of MODES) {
      describe(`Elijah, ${locale}, ${mode}`, () => {
        const html = render(locale, mode);

        it("has one h1, the name, then the sections' h2 in order and h3 for the groups", () => {
          expect(headings(html, 1)).toEqual(["Elijah Buchan"]);
          expect(headings(html, 2)).toEqual(mode === "owner" ? H2[locale].owner : H2[locale].preview);
          expect(headings(html, 3)).toEqual(["Elijah Buchan", "BUCHAN"]);
        });

        it("keeps each figure machine-readable, and the account without a number for its owner only", () => {
          expect(html).toContain('<data data-kit-figure="true" value="83117"');
          expect(html).toContain('value="678000"');
          expect(html.includes('data-kit-reach="youtube"')).toBe(mode === "owner");
        });

        it("is the kit's root: uncounted, in the page's language and direction", () => {
          const root = tagWith(html, "data-media-kit");
          expect(root).toContain('data-uncounted="true"');
          expect(root).toContain(`lang="${locale}"`);
          expect(root).toContain(`dir="${locale === "ar" ? "rtl" : "ltr"}"`);
        });

        it("keeps the bar, the buttons, the panels and the placeholders off paper", () => {
          expect(classOf(tagWith(html, "data-kit-bar"))).toContain("print:hidden");
          expect(classOf(tagWith(html, "data-app-hide"))).toContain("print:hidden");
          for (const placeholder of html.matchAll(/<[a-z]+ [^>]*data-kit-placeholder[^>]*>/g)) expect(classOf(placeholder[0])).toContain("print:hidden");
          if (mode === "preview") expect(classOf(tagWith(html, "data-kit-invite"))).toContain("print:hidden");
          else expect(html).not.toContain("data-kit-invite");
          // The cover's actions.
          const actions = /<div class="([^"]*)"><a href="mailto:[^"]*" data-kit-enquiry="cover"/.exec(html);
          expect(actions?.[1]?.split(" ")).toContain("print:hidden");
        });

        it("prints on A4 from its own sheet, never inside the dashboard", () => {
          expect(html.includes("@page{size:A4")).toBe(mode !== "owner");
          expect(html.includes("scroll-padding-top")).toBe(mode !== "owner");
        });

        it("draws no shadow and no underline", () => {
          const classes = [...html.matchAll(/ class="([^"]*)"/g)].flatMap((match) => (match[1] ?? "").split(/\s+/));
          expect(classes.filter((name) => /(^|:)(shadow|drop-shadow|inset-shadow|text-shadow)(-|$)|(^|:)underline$|underline-offset|(^|:)decoration-/.test(name))).toEqual([]);
        });

        it("links only to the web, a mail program, the site itself or a part of the kit", () => {
          for (const [, href = ""] of html.matchAll(/ href="([^"]*)"/g)) expect(href).toMatch(/^(https?:\/\/|mailto:|\/|#)/);
        });

        it("loads pictures only through the site's own optimizer", () => {
          for (const [, src = ""] of html.matchAll(/<img [^>]*src="([^"]*)"/g)) expect(src).toMatch(/^\/_next\/(image|static)/);
        });

        it("names each reach cell by what it shows, never by an aria-label", () => {
          const cells = [...html.matchAll(/<li data-kit-reach="[^"]*"[^>]*><a [^>]*>/g)].map((match) => match[0]);
          expect(cells.length).toBeGreaterThan(0);
          for (const cell of cells) expect(cell).not.toContain("aria-label");
        });

        it("repeats the page's headline numbers as written, not as links", () => {
          const list = /<dl [^>]*>(.*?)<\/dl>/.exec(html)?.[1] ?? "";
          expect(list).not.toContain("<a ");
          const values = [...list.matchAll(/<dd data-kit-figure="true"[^>]*>([^<]*)<\/dd>/g)].map((match) => match[1]);
          expect(values).toEqual(previewPage("elijahbuchan", locale, NOW)?.page.profile.stats?.map((stat) => stat.value));
        });

        it("writes the enquiry in the page's language, to the page's address", () => {
          const enquiry = / href="(mailto:[^"]*)" data-kit-enquiry="bar"/.exec(html)?.[1] ?? "";
          expect(enquiry).toMatch(/^mailto:info@buchan-official\.com\?subject=/);
          const subject = decodeURIComponent(/subject=([^&]*)/.exec(enquiry)?.[1] ?? "");
          expect(subject).toBe(MESSAGES[locale].mediaKit.enquiry.subject.replace("{name}", "Elijah Buchan"));
        });

        it("has unique ids, none of them the dashboard's anchors", () => {
          const ids = [...html.matchAll(/ id="([^"]*)"/g)].map((match) => match[1] ?? "");
          expect(new Set(ids).size).toBe(ids.length);
          if (mode === "owner") {
            const anchors = new Set<string>(Object.values(NAV_ANCHORS));
            // React's own ids (`useId`, the verified mark's title) are unique in the document by construction.
            const own = ids.filter((id) => !/^(_R_|«)/.test(id));
            expect(own.filter((id) => anchors.has(id) || id.startsWith("kit-") || !id.startsWith("mkp-"))).toEqual([]);
          } else {
            expect(ids).toEqual(expect.arrayContaining(["kit", "reach", "collaborations", "work", "contact", "mk-reach-title", "mk-contact-title"]));
          }
        });
      });
    }
  }

  it("without an e-mail: no enquiry anywhere and no e-mail row; the panel keeps its title and the PDF", () => {
    const base = previewPage("elijahbuchan", "en", NOW)?.page;
    if (!base) throw new Error("no page");
    const page = { ...base, blocks: base.blocks.filter((block) => !(block.type === "link" && block.url.startsWith("mailto:"))) };
    const html = render("en", "public", page);
    expect(html).not.toContain("mailto:");
    expect(html).not.toContain("data-kit-enquiry");
    expect(html).not.toContain("Copy e-mail address");
    expect(headings(html, 2).at(-1)).toBe("Work with Elijah Buchan");
    expect(html).toContain("Save as PDF");
  });

  it("hides the PDF hint wherever its button is hidden: without script, on paper and in the iPhone app", () => {
    for (const mode of MODES) {
      const html = render("en", mode);
      const hint = new RegExp(`<p [^>]*>${MESSAGES.en.mediaKit.pdf.hint.replace(/[.']/g, (char) => (char === "'" ? "&#x27;" : "\\."))}</p>`).exec(html)?.[0] ?? "";
      expect(hint, mode).not.toBe("");
      // The button's own wrapper (print-island.tsx) carries the same three.
      for (const tag of [hint, tagWith(html, "data-app-hide")]) {
        expect(tag, mode).toContain("data-app-hide");
        expect(classOf(tag), mode).toEqual(expect.arrayContaining(["[@media(scripting:none)]:hidden", "print:hidden"]));
      }
    }
  });

  it("the public kit names nothing as missing; the prepared kit names what its person adds", () => {
    expect(render("en", "public")).not.toContain("Still to add");
    expect(text(/<div data-kit-invite[^>]*>(.*?)<\/div>/.exec(render("en", "preview"))?.[1] ?? "")).toBe("Still to add once you claim this pageSubscribers on YouTubeAudience factsServices and rates");
  });

  it("the sample kit at every limit draws every part, prices with their one caption", () => {
    for (const locale of LOCALES) {
      const html = render(locale, "public", sampleKitPage(locale));
      expect(headings(html, 1)).toHaveLength(1);
      expect(headings(html, 2)).toHaveLength(7);
      expect(html.match(/data-kit-reach=/g)).toHaveLength(8);
      // The twelve collaboration rows, each under its own hairline (no line under the last).
      expect(html.match(/<li class="grid min-w-0 border-t/g)).toHaveLength(12);
      expect(html).not.toMatch(/<li [^>]*border-b/);
      expect(html).toContain(MESSAGES[locale].mediaKit.offer.guide);
    }
  });

  it("never starts a wrapped line of facts or of things still to add with a separator", () => {
    for (const locale of LOCALES) {
      const sample = render(locale, "public", sampleKitPage(locale));
      // Each fact has its own glyph instead of a separator before it; topics, and a reach cell's second number, bind
      // each dot to the word before it.
      expect(sample).not.toMatch(/<span aria-hidden="true">·<\/span>/);
      expect(sample).toContain((sampleKitPage(locale).profile.mediaKit?.topics ?? []).join("\u00A0· "));
      expect(sample).toMatch(/<span class="text-creator-fg-muted">\u00A0· /);
      expect(sample).not.toMatch(/<span class="text-creator-fg-muted"> · /);
      // Each item still to add has its own mark.
      const invite = /<div data-kit-invite[^>]*>(.*?)<\/ul>/.exec(render(locale, "preview"))?.[1] ?? "";
      expect(invite.match(/<li /g)?.length).toBe(invite.match(/rounded-full border border-current/g)?.length);
      expect(invite).not.toContain("·");
    }
  });

  it("keeps each testimonial whole on one sheet of paper, framed instead of filled", () => {
    const html = render("en", "public", sampleKitPage("en"));
    expect(html).toContain("print:[&amp;_figure]:break-inside-avoid");
    expect(html).toContain("print:[&amp;_figure]:bg-transparent");
  });
});
