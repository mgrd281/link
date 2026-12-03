import { readFileSync } from "node:fs";
import path from "node:path";

import { pageSchema, type Block, type BlockOf, type Page } from "@linkyo/blocks";
import { MAX_EVENT_DATES, MAX_GALLERY_IMAGES } from "@linkyo/blocks/rules";
import { resolveCreatorTheme, type CreatorThemeConfig } from "@linkyo/tokens/creator";
import { NextIntlClientProvider } from "next-intl";
import { createElement, isValidElement, type ReactNode } from "react";
import type * as JsxDevRuntime from "react/jsx-dev-runtime";
import { jsxDEV } from "react/jsx-dev-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { EventTabs } from "./events";
import { DATES_FOLD_FROM, DATES_SHOWN, foldAt } from "./events-fold";
import { PosterRenderer } from "./renderer";
import { longListsSample } from "./sample-long-lists";

// A full gallery (50 photos) and a full date list (100 dates) as a creator page draws them (ADR 0096): rendered to
// HTML in Node, as section-action.test.ts does.

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: unknown }) => createElement("a", { href, ...rest }, children as never),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/",
}));

/**
 * The server renderer does not check keys: React warns about two children with one key only when it reconciles
 * them in the browser. So every element the page's own code creates is looked at here as it is created: a list of
 * children (an array, `{items.map(…)}`) whose keys repeat is recorded, as the browser's React would warn about it.
 */
const repeatedKeys: string[] = [];
/** The props each month-tabs island is drawn with: what the page sends to the browser for it. */
const islandProps: Record<string, unknown>[] = [];
vi.mock("react/jsx-dev-runtime", async (importOriginal) => {
  const runtime = await importOriginal<typeof JsxDevRuntime>();
  const keyed = (list: readonly unknown[]) => {
    const seen = new Set<string>();
    for (const child of list) {
      if (Array.isArray(child)) keyed(child);
      else if (isValidElement(child) && child.key !== null) {
        if (seen.has(child.key)) repeatedKeys.push(child.key);
        seen.add(child.key);
      }
    }
  };
  const jsxDEV: typeof runtime.jsxDEV = (type, props, key, isStatic, ...rest) => {
    if (typeof type === "function" && type.name === "EventTabsIsland") islandProps.push({ ...(props as Record<string, unknown>) });
    const children = (props as { children?: unknown } | null)?.children;
    // Children written one by one are positions; a list among them, or a list given alone, is keyed.
    if (Array.isArray(children)) for (const list of isStatic ? children.filter(Array.isArray) : [children]) keyed(list as unknown[]);
    return runtime.jsxDEV(type, props, key, isStatic, ...rest);
  };
  return { ...runtime, jsxDEV };
});

type Locale = "de" | "en" | "ar";
const MESSAGES = { de, en, ar };
const NOW = new Date("2026-12-01T12:00:00Z");

const html = (element: ReactNode, locale: Locale): string =>
  renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], timeZone: "Europe/Berlin", now: NOW, children: element }));

const base = { visible: true, highlight: false } as const;
type EventItem = BlockOf<"events">["items"][number];

const page = (blocks: Block[], locale: Locale = "de"): Page => ({
  profile: { username: "mila", displayName: "Mila Aurel", bio: "Musik aus Hamburg.", avatar: { src: "sample:mila-hero", alt: "" }, verified: false, locale },
  blocks,
});
// Drawn at NOW (ADR 0097): the renderer leaves out shows that have ended, so a fixed clock keeps these dates upcoming.
const render = (blocks: Block[], config: CreatorThemeConfig, { locale = "de", preview = false }: { locale?: Locale; preview?: boolean } = {}): string =>
  html(createElement(PosterRenderer, { page: page(blocks, locale), theme: resolveCreatorTheme(config, { rtlScript: locale === "ar" }), preview, now: NOW }), locale);

/** `count` dates `step` days apart from `first`, each in its own city. */
function dates(count: number, first = "2027-03-01", step = 1): EventItem[] {
  return Array.from({ length: count }, (_, index) => ({
    date: new Date(Date.parse(`${first}T00:00:00Z`) + index * step * 86_400_000).toISOString().slice(0, 10),
    city: `Stadt ${String(index + 1)}`,
    venue: "Halle am Fluss",
    url: `https://tickets.example.com/${String(index + 1)}`,
    status: "onsale" as const,
  }));
}
const events = (items: EventItem[]): BlockOf<"events"> => ({ ...base, id: "tour", type: "events", title: "Shows & Tickets", items });
/** `count` photos from four files, so sources repeat (a demo picture picked twice has one data URL). */
const gallery = (count: number): BlockOf<"gallery"> => ({
  ...base,
  id: "pictures",
  type: "gallery",
  title: "Bilder",
  images: Array.from({ length: count }, (_, index) => ({ src: `sample:short-${String((index % 4) + 1)}`, alt: `Foto ${String(index + 1)}` })),
});
const tabs = (items: EventItem[], locale: Locale = "de", fold = true) => html(createElement(EventTabs, { items, surface: "bg-creator-surface-2", fold }), locale);

/** Each ordered list in the markup, with its `start` and its rows; rows never hold a list of their own. */
const lists = (markup: string) =>
  [...markup.matchAll(/<ol(?: start="(\d+)")? class="([^"]*)">(.*?)<\/ol>/g)].map((match) => ({
    start: match[1] === undefined ? null : Number(match[1]),
    className: match[2] ?? "",
    rows: (match[3] ?? "").match(/<li>/g)?.length ?? 0,
    at: match.index,
  }));
const summaries = (markup: string) => [...markup.matchAll(/<summary([^>]*)>(.*?)<\/summary>/g)].map((match) => ({ attributes: match[1] ?? "", text: (match[2] ?? "").replace(/<[^>]+>/g, "") }));

let errors: MockInstance<typeof console.error>;
beforeEach(() => {
  repeatedKeys.length = 0;
  islandProps.length = 0;
  errors = vi.spyOn(console, "error");
});
afterEach(() => {
  errors.mockRestore();
});

describe("the key check itself", () => {
  it("records keys that repeat in a list, and only there", () => {
    jsxDEV("ul", { children: [jsxDEV("li", {}, "a", false), jsxDEV("li", {}, "a", false)] }, undefined, false);
    expect(repeatedKeys).toEqual(["a"]);
    // Children written one by one are positions, not keys.
    jsxDEV("div", { children: [jsxDEV("span", {}, undefined, false), jsxDEV("span", {}, undefined, false)] }, undefined, true);
    expect(repeatedKeys).toEqual(["a"]);
  });
});

describe("a gallery of 50 photos (ADR 0096)", () => {
  it("swipes in one row of 50, every picture loaded as the visitor reaches it", () => {
    const markup = render([gallery(MAX_GALLERY_IMAGES)], { template: "nocturne" });
    const region = /<div role="region" aria-label="[^"]*Bilder[^"]*"[^>]*>(.*?)<\/ul><\/div>/.exec(markup)?.[1] ?? "";
    expect(region.match(/<li /g)).toHaveLength(MAX_GALLERY_IMAGES);
    const images = region.match(/<img [^>]*>/g) ?? [];
    expect(images).toHaveLength(MAX_GALLERY_IMAGES);
    for (const image of images) {
      expect(image).toContain('loading="lazy"');
      expect(image).not.toContain('fetchpriority="high"');
    }
    expect(markup).toContain('alt="Foto 50"');
    // Four files, fifty photos: their sources repeat, their keys do not.
    expect(repeatedKeys).toEqual([]);
    expect(errors).not.toHaveBeenCalled();
  });

  it("keys every picture by its place on a canvas page, in Leuchttisch's rows and in a portfolio's sheet too", () => {
    for (const config of [{ template: "nocturne", desktop: "canvas" }, { template: "leuchttisch" }, { template: "werkbogen" }] as const) {
      const markup = render([gallery(MAX_GALLERY_IMAGES)], config);
      expect(markup.match(/alt="Foto \d+"/g), config.template).toHaveLength(MAX_GALLERY_IMAGES);
      expect(repeatedKeys, config.template).toEqual([]);
    }
    expect(errors).not.toHaveBeenCalled();
  });
});

describe("a long date list folds from 13 dates (ADR 0096)", () => {
  it("folds at 13, and then after the tenth date", () => {
    expect([DATES_SHOWN, DATES_FOLD_FROM]).toEqual([10, 13]);
    expect(foldAt(0)).toBeNull();
    expect(foldAt(12)).toBeNull();
    expect(foldAt(13)).toBe(10);
    expect(foldAt(MAX_EVENT_DATES)).toBe(10);
  });

  it("draws 12 dates of one month whole, in one list, as before", () => {
    const markup = tabs(dates(12));
    // The list alone in the events wrapper (ADR 0097: one [data-events] around whatever EventTabs draws).
    const wrapper = '<div data-events="">';
    expect(markup.startsWith(wrapper) && markup.endsWith("</div>")).toBe(true);
    expect(lists(markup)).toEqual([{ start: null, className: "grid gap-2", rows: 12, at: wrapper.length }]);
    expect(markup).not.toContain("<details");
  });

  it("shows 10 of 13 dates and the other 3 behind a summary that opens without script", () => {
    const markup = tabs(dates(13));
    const [head, rest, ...more] = lists(markup);
    expect(more).toEqual([]);
    expect(head).toMatchObject({ start: null, className: "grid gap-2", rows: 10 });
    expect(rest).toMatchObject({ start: 11, rows: 3 });
    // The summary between the two lists, in the details that holds the rest: the second list follows the control.
    const details = markup.indexOf("<details");
    expect(details).toBeGreaterThan(markup.indexOf("</ol>"));
    expect(rest?.at).toBeGreaterThan(markup.indexOf("</summary>"));
    expect(markup.indexOf("</details>")).toBeGreaterThan(rest?.at ?? Infinity);
    // Its own role (no role="button"), so the page statistics never count it as a tap; a 44 px target in the link colour.
    const [summary] = summaries(markup);
    expect(summary?.text).toBe("Alle 13 Termine zeigen");
    expect(summary?.attributes).not.toMatch(/\brole=/);
    for (const token of ["min-h-touch-target", "text-creator-accent-text", "hover:text-creator-fg", "focus-visible:focus-ring", "list-none"]) {
      expect(summary?.attributes.split(/[\s"]/), token).toContain(token);
    }
    // The chevron turns as the fold opens, and not with reduced motion.
    expect(markup).toMatch(/<svg[^>]*class="[^"]*group-open\/more:rotate-180[^"]*motion-reduce:transition-none[^"]*"[^>]*aria-hidden="true"/);
    expect(markup).not.toMatch(/underline|shadow/);
  });

  it("with 100 dates over ten months: eleven tabs, and the All view folds after its tenth date", () => {
    const items = dates(MAX_EVENT_DATES, "2027-01-03", 3);
    const markup = tabs(items, "en");
    const tablist = /<div role="tablist"[^>]*>(.*?)<\/div>/.exec(markup)?.[1] ?? "";
    expect(tablist.match(/role="tab"/g)).toHaveLength(11);
    expect(tablist).toMatch(/^<button[^>]*aria-selected="true"[^>]*>All<\/button>/);
    const panel = markup.slice(markup.indexOf('role="tabpanel"'));
    expect(lists(panel).map(({ start, rows }) => ({ start, rows }))).toEqual([
      { start: null, rows: 10 },
      { start: 11, rows: 90 },
    ]);
    const [summary, ...others] = summaries(panel);
    expect(others).toEqual([]);
    expect(summary?.text).toBe("Show all 100 dates");
    expect(summary?.attributes).not.toMatch(/\brole=/);
    expect(repeatedKeys).toEqual([]);
  });

  it("in Arabic: the same fold in the page's words", () => {
    const one = tabs(dates(20), "ar");
    expect(summaries(one).map(({ text }) => text)).toEqual(["عرض كل المواعيد (20)"]);
    const many = tabs(dates(MAX_EVENT_DATES, "2027-01-03", 3), "ar");
    expect(summaries(many).map(({ text }) => text)).toEqual(["عرض كل المواعيد (100)"]);
  });

  it("on the page, folds; in the dashboard's preview, draws every date", () => {
    const items = dates(MAX_EVENT_DATES, "2027-01-03", 3);
    const live = render([events(items)], { template: "nocturne" }, { locale: "en" });
    expect(summaries(live).map(({ text }) => text)).toEqual(["Show all 100 dates"]);
    const preview = render([events(items)], { template: "nocturne" }, { locale: "en", preview: true });
    expect(preview).not.toContain("<details");
    expect(lists(preview).map(({ rows }) => rows)).toEqual([MAX_EVENT_DATES]);
    // One month, the server's own list: the same.
    const month = render([events(dates(20))], { template: "nocturne" }, { preview: true });
    expect(month).not.toContain("<details");
    expect(lists(month).map(({ rows }) => rows)).toEqual([20]);
  });

  it("leaves the island its slicing only: the classes' type, no fold module, no new words (ADR 0008, 0094's island diet)", () => {
    const island = readFileSync(path.join(import.meta.dirname, "events-island.tsx"), "utf8");
    expect(island).toMatch(/^import type \{ EventsFoldClasses \} from "\.\/events-classes";$/m);
    expect(island).not.toMatch(/^import (?!type )[^;]*from "\.\/events-(?:classes|fold)";$/m);
    expect([...island.matchAll(/\bt\("([^"]+)"/g)].map((match) => match[1]).sort()).toEqual(["allDates", "filterMonths"]);
  });

  it("sends the island the fold's classes and summary only when its list folds (ADR 0094's island diet)", () => {
    // Twelve dates over two months: tabs, no fold, so nothing of the fold goes to the browser.
    tabs(dates(12, "2027-03-25"));
    expect(islandProps).toHaveLength(1);
    expect(Object.keys(islandProps[0] ?? {}).sort()).toEqual(["months", "rows"]);
    // A hundred: the fold, its summary and its classes.
    islandProps.length = 0;
    tabs(dates(MAX_EVENT_DATES, "2027-01-03", 3));
    expect(islandProps).toHaveLength(1);
    expect(islandProps[0]).toMatchObject({ fold: { shown: DATES_SHOWN } });
    expect(Object.keys(islandProps[0] ?? {}).sort()).toEqual(["classes", "fold", "months", "rows", "summary"]);
    // The dashboard's preview draws every date: no fold there either.
    islandProps.length = 0;
    tabs(dates(MAX_EVENT_DATES, "2027-01-03", 3), "de", false);
    expect(Object.keys(islandProps[0] ?? {}).sort()).toEqual(["months", "rows"]);
  });

  it("keys dates by their place: a matinee and an evening show in one city on one day are two rows", () => {
    const [first] = dates(1);
    if (!first) throw new Error("no date");
    for (const items of [
      [first, { ...first, time: "20:00" }],
      [first, { ...first, time: "20:00" }, { ...first, date: "2027-04-02" }],
    ]) {
      const markup = tabs(items);
      expect(lists(markup).reduce((sum, list) => sum + list.rows, 0)).toBe(items.length);
    }
    expect(repeatedKeys).toEqual([]);
    expect(errors).not.toHaveBeenCalled();
  });
});

describe("the long-lists sample (?page=long-lists)", () => {
  const poster = (locale: Locale): Page => {
    // The Poster sample's own shape, as loadSamplePage gives it: a "tour" events block among others.
    const tour = events(dates(6, "2026-11-28", 20));
    return page([{ ...base, id: "intro", type: "text", text: "Hallo" }, tour, { ...base, id: "website", type: "link", title: "Website", url: "https://example.com" }], locale);
  };

  for (const locale of ["de", "en", "ar"] as const) {
    it(`${locale}: fills the tour with 100 dates over ten months and adds 50 photos after it, every block valid`, () => {
      const sample = longListsSample(poster(locale), locale);
      expect(pageSchema.safeParse(sample).success).toBe(true);
      expect(sample.blocks.map((block) => block.id)).toEqual(["intro", "tour", "tour-photos", "website"]);
      const [, tour, photos] = sample.blocks;
      if (tour?.type !== "events" || photos?.type !== "gallery") throw new Error("no full blocks");
      expect(tour.title).toBe("Shows & Tickets");
      expect(tour.items).toHaveLength(MAX_EVENT_DATES);
      expect(tour.items[0]?.date).toBe("2027-01-03");
      expect(new Set(tour.items.map((item) => item.date.slice(0, 7))).size).toBe(10);
      expect(new Set(tour.items.map((item) => item.status))).toEqual(new Set(["onsale", "few", "soldout"]));
      expect(tour.items.some((item) => item.time === undefined)).toBe(true);
      // Two days with a matinee and an evening show in the same city.
      const pairs = tour.items.filter((item, index) => index > 0 && item.date === tour.items[index - 1]?.date && item.city === tour.items[index - 1]?.city);
      expect(pairs).toHaveLength(2);
      expect(photos.images).toHaveLength(MAX_GALLERY_IMAGES);
      expect(photos.images[49]?.alt).toBe({ de: "Foto 50", en: "Photo 50", ar: "صورة 50" }[locale]);
      if (locale === "ar") expect(tour.items.every((item) => /^[؀-ۿ\s]+$/.test(item.city))).toBe(true);
    });
  }

  it("draws without a repeated key, with the fold and 50 photos", () => {
    const markup = html(createElement(PosterRenderer, { page: longListsSample(poster("de"), "de"), theme: resolveCreatorTheme({ template: "nocturne" }), now: NOW }), "de");
    expect(summaries(markup).map(({ text }) => text)).toEqual(["Alle 100 Termine zeigen"]);
    expect(markup.match(/alt="Foto \d+"/g)).toHaveLength(MAX_GALLERY_IMAGES);
    expect(repeatedKeys).toEqual([]);
    expect(errors).not.toHaveBeenCalled();
  });
});
