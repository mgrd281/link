import type { Block, BlockOf, Page } from "@linkyo/blocks";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { TooltipProvider } from "@linkyo/ui";
import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import en from "@/messages/en.json";

import { DirectionRenderer } from "../direction-renderer";
import { PreviewPane } from "../editor/preview-pane";
import type { DirectionId } from "../registry";
import { PosterRenderer } from "./renderer";

/**
 * Past events leave the page by themselves (ADR 0097): the Poster draws only the shows that have not ended at the
 * instant it is given (`now`, else the current time), its month tabs and its fold count those, and a section left
 * with nothing but ended shows is gone, title and all, unless its title carries an action. Every date is a
 * `<time dateTime>`, and the list sits in one `[data-events]` wrapper. Rendered to HTML in Node.
 *
 * A show ends once its day is over everywhere on Earth: 12:00 UTC on the next day. At 2026-12-07T00:00Z the show of
 * 2026-12-05 has ended (since 2026-12-06T12:00Z), the one of 2026-12-06 has not (until 2026-12-07T12:00Z).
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

const NOW = new Date("2026-12-07T00:00:00Z");
/** Before any show here ended: the clock the prop has to win over. */
const EARLIER = new Date("2026-11-01T00:00:00Z");

type EventItem = BlockOf<"events">["items"][number];
const base = { visible: true, highlight: false } as const;

const show = (date: string, city: string): EventItem => ({ date, city, venue: "Halle am Fluss", url: `https://tickets.example.com/${city}`, status: "onsale" });
/** `count` shows a day apart from `first`, each in its own city. */
const days = (count: number, first: string): EventItem[] =>
  Array.from({ length: count }, (_, index) => show(new Date(Date.parse(`${first}T00:00:00Z`) + index * 86_400_000).toISOString().slice(0, 10), `Stadt ${String(index + 1)}`));
const events = (items: EventItem[], title?: string): BlockOf<"events"> => ({ ...base, id: "tour", type: "events", ...(title ? { title } : {}), items });
const header = (title: string, action?: { label: string; url: string }): BlockOf<"header"> => ({ ...base, id: `header-${title}`, type: "header", title, ...(action ? { action } : {}) });
const link = (title: string): BlockOf<"link"> => ({ ...base, id: `link-${title}`, type: "link", title, url: `https://example.com/${title}` });

const page = (blocks: Block[]): Page => ({
  profile: { username: "mila", displayName: "Mila Aurel", bio: "Music from Hamburg.", avatar: { src: "sample:mila-hero", alt: "" }, verified: false, locale: "en" },
  blocks,
});
const theme = resolveCreatorTheme({ template: "nocturne" });

const html = (element: ReactNode): string =>
  renderToStaticMarkup(createElement(NextIntlClientProvider, { locale: "en", messages: en, timeZone: "Europe/Berlin", now: NOW, children: element }));

/** The `dateTime` of every date drawn, in order. */
const dates = (markup: string): string[] => [...markup.matchAll(/<time dateTime="([^"]+)"/g)].map((match) => match[1] ?? "");
const wrappers = (markup: string): number => markup.match(/ data-events=""/g)?.length ?? 0;
/** The month each tab stands for ("all" first), read from its id. */
const tabs = (markup: string): string[] => [...markup.matchAll(/role="tab" id="[^"]*-tab-([^"]+)"/g)].map((match) => match[1] ?? "");
const headings = (markup: string): string[] => [...markup.matchAll(/<h2[^>]*>(.*?)<\/h2>/g)].map((match) => (match[1] ?? "").replace(/<[^>]+>/g, ""));
const summaries = (markup: string): string[] => [...markup.matchAll(/<summary[^>]*>(.*?)<\/summary>/g)].map((match) => (match[1] ?? "").replace(/<[^>]+>/g, ""));

const TOUR = [show("2026-12-05", "Leipzig"), show("2026-12-20", "Wien"), show("2027-01-10", "Graz")];

describe.each([
  { how: "the `now` prop (over a clock where nothing has ended)", prop: NOW, clock: EARLIER },
  { how: "the clock, without the prop (the default)", prop: undefined, clock: NOW },
])("the Poster at 2026-12-07T00:00Z, through $how", ({ prop, clock }) => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(clock);
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  const draw = (blocks: Block[], preview = false): string => html(createElement(PosterRenderer, { page: page(blocks), theme, preview, ...(prop ? { now: prop } : {}) }));

  it("draws the two upcoming shows as dates, in one [data-events] wrapper, under All and their two months", () => {
    const markup = draw([events(TOUR, "Shows")]);
    expect(dates(markup)).toEqual(["2026-12-20", "2027-01-10"]);
    expect(markup).not.toContain("Leipzig");
    expect(wrappers(markup)).toBe(1);
    expect(markup.match(/role="tablist"/g)).toHaveLength(1);
    expect(tabs(markup)).toEqual(["all", "2026-12", "2027-01"]);
    expect(headings(markup)).toContain("Shows");
  });

  it("with only December left draws a plain list: no tabs, no island", () => {
    // November and December before the trim, so the page had tabs until its November show ended.
    const items = [show("2026-11-28", "Dresden"), show("2026-12-05", "Leipzig"), show("2026-12-20", "Wien"), show("2026-12-28", "Linz")];
    const markup = draw([events(items, "Shows")]);
    expect(dates(markup)).toEqual(["2026-12-20", "2026-12-28"]);
    expect(wrappers(markup)).toBe(1);
    expect(markup).not.toContain('role="tablist"');
    expect(markup).not.toContain('role="tab"');
  });

  it("with every show ended draws no date list and leaves no heading without content", () => {
    const ended = [show("2026-11-28", "Dresden"), show("2026-12-05", "Leipzig")];
    // A titled events block, and an untitled one under a header of its own: both sections go, the next stays.
    const markup = draw([events(ended, "Shows"), header("Tour"), { ...events(ended), id: "tour-2" }, header("Elsewhere"), link("Website")]);
    expect(wrappers(markup)).toBe(0);
    expect(dates(markup)).toEqual([]);
    expect(headings(markup)).toEqual(["Elsewhere"]);
    expect(markup).not.toContain("Leipzig");
  });

  it("keeps a header with an action over only ended shows: its title and its button", () => {
    const markup = draw([header("Tour", { label: "All dates", url: "https://tickets.example.com/mila" }), events([show("2026-12-05", "Leipzig")])]);
    expect(wrappers(markup)).toBe(0);
    expect(headings(markup)).toEqual(["Tour"]);
    expect(markup).toMatch(/<a href="https:\/\/tickets\.example\.com\/mila"[^>]* data-section-action="foot"/);
    expect(markup).toContain("All dates");
  });

  describe("with the long lists (ADR 0096)", () => {
    it("draws 12 of 15 shows when 3 have ended, without the fold (it starts at 13)", () => {
      const markup = draw([events(days(15, "2026-12-03"), "Shows")]);
      expect(dates(markup)).toHaveLength(12);
      expect(dates(markup)[0]).toBe("2026-12-06");
      expect(markup).not.toContain("<details");
      expect(summaries(markup)).toEqual([]);
    });

    it('counts only the upcoming shows in "Show all"', () => {
      const markup = draw([events(days(20, "2026-12-03"), "Shows")]);
      expect(summaries(markup)).toEqual(["Show all 17 dates"]);
      expect(dates(markup)).toHaveLength(17);
      // The dashboard's preview never folds, and trims the same way.
      const preview = draw([events(days(20, "2026-12-03"), "Shows")], true);
      expect(preview).not.toContain("<details");
      expect(dates(preview)).toHaveLength(17);
    });

    // limits × past-events (PLAN §9.3, wave 1): the fold with 50 dates, some of them ended.
    it("folds 50 dates of which 16 have ended as 34: the months still ahead, ten, then the rest from 11", () => {
      // 2026-11-20 to 2027-01-08; at 2026-12-07T00:00Z the 11 November days and 1 to 5 December have ended.
      const markup = draw([events(days(50, "2026-11-20"), "Shows")]);
      expect(dates(markup)).toHaveLength(34);
      expect(dates(markup)[0]).toBe("2026-12-06");
      expect(dates(markup).at(-1)).toBe("2027-01-08");
      // November is gone from the tabs with its last show; the island folds its All view.
      expect(tabs(markup)).toEqual(["all", "2026-12", "2027-01"]);
      expect(summaries(markup)).toEqual(["Show all 34 dates"]);
      expect(markup).toContain('<ol start="11"');
      expect(wrappers(markup)).toBe(1);
      expect(markup).not.toContain("Stadt 16<");
      expect(markup).toContain("Stadt 17<");
    });

    it("draws 50 dates of which 40 have ended whole: ten left fold nowhere", () => {
      // 2026-10-27 to 2026-12-15: every day up to 5 December has ended, the last ten are ahead.
      const markup = draw([events(days(50, "2026-10-27"), "Shows")]);
      expect(dates(markup)).toHaveLength(10);
      expect(dates(markup)[0]).toBe("2026-12-06");
      expect(markup).not.toContain("<details");
      expect(markup).not.toContain('role="tablist"');
    });
  });
});

describe("every direction and the dashboards' preview (ADR 0097)", () => {
  const blocks = [events([show("2026-12-05", "Leipzig"), show("2026-12-20", "Wien")], "Shows"), link("Website")];

  it.each(["poster", "gallery", "stage", "mosaic"] as const)("%s leaves out an ended show at the given instant", (direction: DirectionId) => {
    const at = (now: Date) => html(createElement(DirectionRenderer, { direction, page: page(blocks), theme, preview: true, now }));
    const before = at(EARLIER);
    expect(before).toContain("Leipzig");
    expect(before).toContain("Wien");
    const after = at(NOW);
    expect(after).not.toContain("Leipzig");
    expect(after).toContain("Wien");
    // Every show ended: the events block is gone, its title with it; the rest of the page stays.
    const gone = html(createElement(DirectionRenderer, { direction, page: page(blocks), theme, preview: true, now: new Date("2026-12-22T00:00:00Z") }));
    expect(gone).not.toContain("Wien");
    expect(gone).not.toContain(">Shows<");
    expect(gone).toContain("Website");
  });

  it("the preview pane hands its instant to the renderer", () => {
    const pane = (now: Date) =>
      html(
        createElement(TooltipProvider, {
          children: createElement(PreviewPane, { direction: "poster", page: page(blocks), theme: { template: "nocturne" }, pageHref: "/en/directions/poster", open: true, onClose: () => undefined, now }),
        }),
      );
    expect(pane(EARLIER)).toContain("Leipzig");
    expect(pane(NOW)).not.toContain("Leipzig");
    expect(pane(NOW)).toContain("Wien");
  });
});
