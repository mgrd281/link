import type { Block, BlockOf, Page } from "@linkyo/blocks";
import { primaryAction } from "@linkyo/blocks/project";
import { resolveCreatorTheme, TEMPLATE_IDS } from "@linkyo/tokens/creator";
import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";

import { PosterRenderer } from "./renderer";

// The page's one primary action, rendered to HTML in Node: it comes from the contact block and
// from nowhere else, the hero and the bar say the same words, and a page without a contact block
// is exactly the page it was.

type Contact = BlockOf<"contact">;

const base = { visible: true, highlight: false } as const;
const link = (id: string, highlight = false): Block => ({ ...base, highlight, id, type: "link", title: highlight ? "Jetzt Tickets sichern" : id, url: `https://example.com/${id}` });
const contact = (extra: Partial<Contact> = {}): Contact => ({ ...base, id: "contact", type: "contact", title: "Ein Projekt im Kopf?", primary: { label: "Shooting anfragen", url: "mailto:ronja@example.com", icon: "mail" }, ...extra });

/** The eleven templates that existed before the portfolio: none of them may change without a contact block. */
const OLD_TEMPLATES = ["nocturne", "daylight", "marquee", "pulse", "atelier", "mono", "studio", "aura", "folio", "signal", "bloom"] as const;

const html = (
  template: (typeof TEMPLATE_IDS)[number],
  blocks: Block[],
  locale: "de" | "ar" = "de",
  profile: Partial<Page["profile"]> = {},
  looks: { links?: "tiles" | "list" } = {},
): string =>
  renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale,
      messages: locale === "ar" ? ar : de,
      timeZone: "Europe/Berlin",
      children: createElement(PosterRenderer, {
        page: {
          profile: { username: "ronja", displayName: "Ronja Feldkamp", tagline: "Fotografin", bio: "Porträt und Reportage.", avatar: { src: "sample:mila-avatar", alt: "Ronja Feldkamp" }, verified: false, locale, ...profile },
          blocks,
        },
        theme: resolveCreatorTheme({ template, ...looks }, { rtlScript: locale === "ar" }),
      }),
    }),
  );

/** The markup of the hero's row and of the bar's button (the opening tag and what is inside). */
const heroRow = (markup: string): string | null => /<div data-hero-actions[\s\S]*?<\/div><\/div>/.exec(markup)?.[0] ?? null;
const barButton = (markup: string): string | null => /<a [^>]*data-bar-action[\s\S]*?<\/a>/.exec(markup)?.[0] ?? null;
const words = (fragment: string | null): string => (fragment ?? "").replace(/<[^>]+>/g, "");
/** The status line: a still dot in the accent, then the text. */
const STATUS_DOT = 'class="size-dot shrink-0 rounded-full bg-creator-accent"';

afterEach(() => {
  vi.useRealTimers();
});

/** The portfolio templates and Laufbahn, then Stage 3's three portfolio templates. */
const PORTFOLIO_TEMPLATES = ["werkbogen", "tiefdruck", "laufbahn", "leuchttisch", "grundriss", "logbuch"] as const;

describe("the list of old templates", () => {
  it("is every template but the portfolio templates and Laufbahn", () => {
    expect([...OLD_TEMPLATES, ...PORTFOLIO_TEMPLATES].sort()).toEqual([...TEMPLATE_IDS].sort());
  });
});

describe("a page with a contact block", () => {
  it.each(TEMPLATE_IDS)("%s: the hero shows the primary action, and the bar says the same words", (template) => {
    const blocks = [link("a"), contact()];
    const markup = html(template, blocks);
    const row = heroRow(markup);
    const bar = barButton(markup);
    expect(row, "hero row").not.toBeNull();
    expect(bar, "bar button").not.toBeNull();
    const label = primaryAction(blocks, new Date())?.label;
    expect(label).toBe("Shooting anfragen");
    if (template === "laufbahn") {
      // Laufbahn pairs the action with "Teilen", an outlined button of the same 48 px (ADR 0069).
      expect(words(/<a [\s\S]*?<\/a>/.exec(row ?? "")?.[0] ?? null)).toBe(label);
      // Its name is its visible label (WCAG 2.5.3): no aria-label that could differ from it.
      expect(row).toMatch(/<button type="button" class="[^"]*">[\s\S]*?<span>Teilen<\/span><\/button>/);
      expect(row).toContain("min-h-control-lg");
    } else {
      expect(words(row)).toBe(label);
      expect(row).toContain("min-h-control-xl");
    }
    expect(words(bar)).toBe(label);
    // Both are plain links to the same address; the hero's button is a full control, the bar's a touch target.
    expect(row).toContain('<a href="mailto:ronja@example.com"');
    expect(bar).toContain('href="mailto:ronja@example.com"');
    expect(bar).toContain("min-h-touch-target");
    expect(bar).toContain("truncate");
    // One row, one bar button: the action is never repeated beyond these (the band is its own block).
    expect(markup.match(/data-hero-actions/g)).toHaveLength(1);
    expect(markup.match(/data-bar-action/g)).toHaveLength(1);
  });

  it("never underlines a link and never carries a shadow", () => {
    const markup = html("werkbogen", [contact({ status: "Frei ab März", links: [{ kind: "cv", url: "https://example.com/cv.pdf" }] })]);
    const row = heroRow(markup) ?? "";
    expect(row).not.toMatch(/underline|decoration-|shadow/);
  });

  it("shows the availability line with a still dot, in the hero only", () => {
    for (const template of ["werkbogen", "tiefdruck", "nocturne"] as const) {
      const markup = html(template, [contact({ status: "Frei ab März 2027" })]);
      // The hero ends at the sentinel; below it the contact band repeats the status where the block
      // stands (plan 1.4.9). The bar never carries it.
      const [hero = "", body = ""] = markup.split("data-poster-sentinel");
      expect(hero.split("Frei ab März 2027"), template).toHaveLength(2);
      expect(hero.split(STATUS_DOT), template).toHaveLength(2);
      expect(body.split("Frei ab März 2027"), template).toHaveLength(2);
      expect(words(barButton(markup)), template).not.toContain("Frei ab März 2027");
      expect(markup, template).not.toContain("animate-pulse");
    }
    // Werkbogen prints it in the row above the button; Tiefdruck beside the portrait, not in the row.
    expect(words(heroRow(html("werkbogen", [contact({ status: "Frei ab März 2027" })])))).toBe("Frei ab März 2027Shooting anfragen");
    expect(words(heroRow(html("tiefdruck", [contact({ status: "Frei ab März 2027" })])))).toBe("Shooting anfragen");
  });

  it("shows no status after its last day, and none when it is empty", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-03-31T12:00:00Z"));
    const dated = [contact({ status: "Frei ab März 2027", statusUntil: "2027-03-31" })];
    for (const template of ["werkbogen", "tiefdruck"] as const) expect(html(template, dated), template).toContain("Frei ab März 2027");
    vi.setSystemTime(new Date("2027-04-01T12:00:00Z"));
    for (const template of ["werkbogen", "tiefdruck", "nocturne"] as const) {
      const markup = html(template, dated);
      expect(markup, template).not.toContain("Frei ab März 2027");
      expect(markup, template).not.toContain(STATUS_DOT);
      // The action itself stays.
      expect(words(heroRow(markup)), template).toBe("Shooting anfragen");
    }
    expect(html("werkbogen", [contact({ status: "   " })])).not.toContain(STATUS_DOT);
  });

  it("calls the CV a PDF only when its address ends in .pdf, and uses the owner's own label when there is one", () => {
    const cv = (url: string, label?: string) => words(heroRow(html("werkbogen", [contact({ links: [{ kind: "email", url: "mailto:ronja@example.com" }, { kind: "cv", url, ...(label ? { label } : {}) }] })])));
    expect(cv("https://example.com/files/lebenslauf.pdf")).toBe("Shooting anfragenLebenslauf (PDF)");
    expect(cv("https://example.com/files/Lebenslauf.PDF?download=1")).toBe("Shooting anfragenLebenslauf (PDF)");
    expect(cv("https://example.com/cv")).toBe("Shooting anfragenLebenslauf");
    expect(cv("https://example.com/pdf-viewer?file=cv")).toBe("Shooting anfragenLebenslauf");
    expect(cv("https://example.com/cv.pdf", "Vita")).toBe("Shooting anfragenVita");
    // Without a CV link there is no second link in the row.
    expect((heroRow(html("werkbogen", [contact({ links: [{ kind: "email", url: "mailto:ronja@example.com" }] })])) ?? "").match(/<a /g)).toHaveLength(1);
    // In Arabic the page's own words.
    const arabic = html("werkbogen", [contact({ links: [{ kind: "cv", url: "https://example.com/cv.pdf" }] })], "ar");
    expect(words(heroRow(arabic))).toBe("Shooting anfragenالسيرة الذاتية (PDF)");
  });

  it("takes the action of the first active contact block only", () => {
    const hidden = contact({ visible: false, primary: { label: "Alt", url: "https://example.com/alt" } });
    const markup = html("tiefdruck", [{ ...hidden, id: "old" }, contact()]);
    expect(words(heroRow(markup))).toBe("Shooting anfragen");
    expect(markup).not.toContain("https://example.com/alt");
    // A hidden contact block alone gives the page no action.
    const none = html("tiefdruck", [hidden]);
    expect(heroRow(none)).toBeNull();
    expect(barButton(none)).toBeNull();
  });
});

describe("a hero that opens with the page's links", () => {
  const photo = { hero: { src: "sample:mila-avatar", alt: "Ronja Feldkamp", w: 960, h: 1200 } };

  it("does not offer the contact action a second time when an opening link already leads there", () => {
    const booking: Block = { ...base, highlight: true, id: "booking", type: "link", title: "Termin buchen", url: "mailto:ronja@example.com" };
    const markup = html("atelier", [booking, link("call"), contact()], "de", photo);
    expect(markup).toContain("data-hero-links");
    expect(heroRow(markup)).toBeNull();
    // The opening link is there once, the closing band and the bar still offer the action.
    expect(markup.split('href="mailto:ronja@example.com"').length - 1).toBe(3);
    expect(words(barButton(markup))).toBe("Shooting anfragen");
  });

  it("offers it under the links when none of them leads there", () => {
    const markup = html("atelier", [link("booking", true), link("call"), contact()], "de", photo);
    expect(markup).toContain("data-hero-links");
    expect(words(heroRow(markup))).toBe("Shooting anfragen");
  });

  // F3: the echo drops the button only. The availability line and the CV say what no opening link says.
  it("keeps the availability line and the CV when it drops the button", () => {
    vi.useFakeTimers({ now: new Date("2026-12-21T10:00:00Z"), toFake: ["Date"] });
    const booking: Block = { ...base, highlight: true, id: "booking", type: "link", title: "Termin buchen", url: "mailto:ronja@example.com" };
    const markup = html("atelier", [booking, link("call"), contact({ status: "Frei ab März", links: [{ kind: "cv", url: "https://example.com/cv.pdf" }] })], "de", photo);
    const hero = markup.slice(markup.indexOf("data-hero-links"), markup.indexOf("data-poster-sentinel"));
    expect(hero).toContain("data-hero-actions");
    expect(hero).toContain("Frei ab März");
    expect(hero).toContain('href="https://example.com/cv.pdf"');
    // The button is not there: the booking above leads to the same address, once.
    expect(hero.split('href="mailto:ronja@example.com"').length - 1).toBe(1);
    expect(hero).not.toContain("Shooting anfragen");
  });

  // F3: only a link that is the page's loud action echoes it: the highlighted one, or any link in the list look.
  it("keeps the button beside a quiet tile that leads to the same address", () => {
    const quiet: Block = { ...base, id: "booking", type: "link", title: "Schreiben", url: "mailto:ronja@example.com" };
    const markup = html("atelier", [quiet, link("call"), contact()], "de", photo);
    expect(words(heroRow(markup))).toBe("Shooting anfragen");
  });

  it("drops the button in the list look, where the opening link is a button of its own", () => {
    const quiet: Block = { ...base, id: "booking", type: "link", title: "Schreiben", url: "mailto:ronja@example.com" };
    const markup = html("atelier", [quiet, link("call"), contact()], "de", photo, { links: "list" });
    expect(markup).toContain("data-hero-pair");
    expect(heroRow(markup)).toBeNull();
  });

  // F4: in the list look, a link that says more than its title (an advertisement, a badge, a code) stays a full tile,
  // so its "Anzeige" label, its badge and its code are never dropped.
  it("keeps an advertisement's label, a badge and a code in the list look", () => {
    const ad: Block = { ...base, id: "ad", type: "link", title: "Massageöl", url: "https://example.com/oel", affiliate: true };
    const badged: Block = { ...base, id: "new", type: "link", title: "Gutschein", url: "https://example.com/gutschein", badge: "Neu" };
    const coded: Block = { ...base, id: "code", type: "link", title: "Shop", url: "https://example.com/shop", code: "CHILI10" };
    // Three opening links at most (HERO_LINKS): the advertisement and the badge first, then the code.
    for (const [blocks, said] of [
      [[ad, badged, link("call")], [de.creator.ad, ">Neu<"]],
      [[coded, link("call")], ["CHILI10"]],
    ] as const) {
      const markup = html("atelier", [...blocks, contact()], "de", photo, { links: "list" });
      const hero = markup.slice(markup.indexOf("data-hero-links"), markup.indexOf("data-poster-sentinel"));
      for (const words of said) expect(hero).toContain(words);
      // The plain link alone is a small button of the pair.
      const pair = /<div data-hero-pair[\s\S]*?<\/div>/.exec(hero)?.[0] ?? "";
      expect(pair).toContain('href="https://example.com/call"');
      for (const block of blocks) if (block.id !== "call" && block.type === "link") expect(pair).not.toContain(block.url);
    }
  });
});

describe("a page without a contact block", () => {
  const blocks = [link("tickets", true), link("shop"), link("kontakt")];

  it.each(OLD_TEMPLATES)("%s: a highlighted link is never promoted: no hero row, no bar button", (template) => {
    expect(primaryAction(blocks, new Date())).toBeNull();
    const markup = html(template, blocks);
    expect(heroRow(markup)).toBeNull();
    expect(barButton(markup)).toBeNull();
    expect(markup).not.toContain("data-hero-actions");
    expect(markup).not.toContain("data-bar-action");
    // The highlighted link is where it was: once, in the page, as a link.
    expect(markup.split("Jetzt Tickets sichern")).toHaveLength(2);
    expect(markup.split('href="https://example.com/tickets"')).toHaveLength(2);
    // Nothing of the wide canvas reaches an old link-in-bio template; Folio has it since Stage 3 (C-06).
    if (template === "folio") expect(markup).toContain("@work:max-w-work");
    else expect(markup).not.toContain("@work:");
  });

  it.each(PORTFOLIO_TEMPLATES)("%s: the same holds on the portfolio templates and on Laufbahn", (template) => {
    const markup = html(template, blocks);
    // Laufbahn's hero always offers "Teilen" (and a jump to the content when there is a section to
    // read); a highlighted link is never promoted there either.
    if (template === "laufbahn") expect(words(heroRow(markup))).toBe("Teilen");
    else expect(heroRow(markup)).toBeNull();
    expect(barButton(markup)).toBeNull();
    expect(markup.split("Jetzt Tickets sichern")).toHaveLength(2);
  });
});
