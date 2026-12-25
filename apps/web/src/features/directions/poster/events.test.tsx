import type { Block, BlockOf, Page } from "@linkyo/blocks";
import { withEventFeeds, type EventFeed, type FeedShow } from "@linkyo/blocks/event-feeds";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { NextIntlClientProvider } from "next-intl";
import { isValidElement, type ReactNode } from "react";
import type * as JsxDevRuntime from "react/jsx-dev-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { EventTabs } from "./events";
import { PosterRenderer } from "./renderer";

/**
 * Tour dates from ticket providers (ADR 0104) as the Poster draws them: synced rows look like own rows, one line under
 * the list (or under the month tabs' island) names the provider while at least one drawn row came from a feed, and
 * every row has a key of its own, `ticketmaster:<show id>` or `own:<index>`, so a matinee and an evening show in one
 * city on one day are two rows in the server list and in the island alike. Rendered to HTML in Node.
 */

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => <a href={href} {...rest}>{children}</a>,
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  usePathname: () => "/",
}));
vi.mock("./store-badges", () => ({
  hasBadges: () => false,
  StoreBadges: () => null,
}));

/**
 * The server renderer does not check keys (React warns about two children with one key only when it reconciles them
 * in the browser), so every list of children the page's code creates is looked at as it is created, as in
 * long-lists.test.ts: a repeated key is recorded, and so is every row's key and the island's props.
 */
const seen = vi.hoisted(() => ({ repeated: [] as string[], rows: [] as string[], island: [] as Record<string, unknown>[] }));
vi.mock("react/jsx-dev-runtime", async (importOriginal) => {
  const runtime = await importOriginal<typeof JsxDevRuntime>();
  const keyed = (list: readonly unknown[]) => {
    const keys = new Set<string>();
    for (const child of list) {
      if (Array.isArray(child)) keyed(child);
      else if (isValidElement(child) && child.key !== null) {
        if (keys.has(child.key)) seen.repeated.push(child.key);
        keys.add(child.key);
      }
    }
  };
  const jsxDEV: typeof runtime.jsxDEV = (type, props, key, isStatic, ...rest) => {
    if (typeof type === "function" && type.name === "EventTabsIsland") seen.island.push({ ...(props as Record<string, unknown>) });
    if (type === "li" && key !== undefined) seen.rows.push(String(key));
    const children = (props as { children?: unknown } | null)?.children;
    if (Array.isArray(children)) for (const list of isStatic ? children.filter(Array.isArray) : [children]) keyed(list as unknown[]);
    return runtime.jsxDEV(type, props, key, isStatic, ...rest);
  };
  return { ...runtime, jsxDEV };
});

type Locale = "de" | "en" | "ar";
const MESSAGES = { de, en, ar };
const NOW = new Date("2026-12-07T00:00:00Z");
type EventItem = BlockOf<"events">["items"][number];

const html = (element: ReactNode, locale: Locale = "en"): string =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={MESSAGES[locale]} timeZone="Europe/Berlin" now={NOW}>
      {element}
    </NextIntlClientProvider>,
  );
const tabs = (items: EventItem[], locale: Locale = "en", fold = true) => html(<EventTabs items={items} surface="bg-creator-surface-2" fold={fold} />, locale);

const own = (date: string, city: string, time?: string): EventItem => ({ date, city, venue: "Halle am Fluss", url: `https://tickets.example.com/${city}`, status: "onsale", ...(time ? { time } : {}) });
const synced = (id: string, date: string, city: string, time?: string): EventItem => ({ ...own(date, city, time), url: `https://www.ticketmaster.de/event/${id}`, source: { provider: "ticketmaster", id } });

/** The attribution lines drawn, as text. */
const attributions = (markup: string): string[] => [...markup.matchAll(/<p class="mt-2 text-start text-caption text-creator-fg-muted">(.*?)<\/p>/g)].map((match) => match[1] ?? "");
const LINE = "Dates from <bdi>Ticketmaster</bdi>";

let errors: MockInstance<typeof console.error>;
beforeEach(() => {
  seen.repeated.length = 0;
  seen.rows.length = 0;
  seen.island.length = 0;
  errors = vi.spyOn(console, "error");
});
afterEach(() => {
  expect(errors).not.toHaveBeenCalled();
  errors.mockRestore();
});

/** A row's words, one entry a line, tags dropped. */
const lines = (markup: string): string[] => (/<span class="grid min-w-0 flex-1 gap-0.5">(.*?)<\/span>(?:<span class="grid size-control-md|<\/div>|<\/a>)/.exec(markup)?.[1] ?? "").split(/(?=<span)/).map((line) => line.replace(/<[^>]+>/g, "")).filter((line) => line !== "");

describe("the hour of a show (programme D4 item 2)", () => {
  it("stands on a line of its own after the venue and before the status, with its weekday", () => {
    const show: EventItem = { ...own("2026-12-12", "Wien", "20:00"), status: "soldout", venue: "Ein Saal mit einem sehr langen Namen am anderen Ende der Stadt" };
    expect(lines(tabs([show], "de"))).toEqual(["Wien", "Ein Saal mit einem sehr langen Namen am anderen Ende der Stadt", "Sa · 20:00", "Ausverkauft"]);
    const markup = tabs([show], "de");
    // Its own element, never inside the line that is cut; no second <time>: the row's date is the one machines read.
    expect(markup).toContain('<span data-event-time="" class="text-small text-creator-fg-muted tabular-nums">Sa · 20:00</span>');
    expect(/<span dir="auto" class="[^"]*truncate[^"]*">(.*?)<\/span>/.exec(markup)?.[1]).toBe("Ein Saal mit einem sehr langen Namen am anderen Ende der Stadt");
    expect(markup.match(/<time/g)).toHaveLength(1);
  });

  it("speaks the page's language, and a show without an hour has no such line", () => {
    expect(lines(tabs([own("2026-12-12", "Wien", "20:00")], "en"))).toEqual(["Wien", "Halle am Fluss", "Sat · 20:00"]);
    expect(lines(tabs([own("2026-12-12", "Wien", "20:00")], "ar"))).toEqual(["Wien", "Halle am Fluss", "السبت · 20:00"]);
    expect(tabs([own("2026-12-12", "Wien")])).not.toContain("data-event-time");
  });
});

describe("the attribution line", () => {
  it("is drawn once under a list of one month with a synced row, inside the [data-events] wrapper", () => {
    const markup = tabs([own("2026-12-10", "Graz"), synced("G5vZ1", "2026-12-12", "Wien")]);
    expect(attributions(markup)).toEqual([LINE]);
    expect(markup.indexOf("<p ")).toBeGreaterThan(markup.lastIndexOf("</ol>"));
    expect(markup.startsWith('<div data-events="">') && markup.endsWith("</p></div>")).toBe(true);
    expect(markup).not.toContain('role="tablist"');
  });

  it("is drawn once under the island with two or more months, outside it", () => {
    const markup = tabs([synced("G5vZ1", "2026-12-12", "Wien"), own("2027-01-10", "Graz"), synced("G5vZ2", "2027-02-02", "Linz")]);
    expect(markup.match(/role="tablist"/g)).toHaveLength(1);
    expect(attributions(markup)).toEqual([LINE]);
    // After the tab panel's list, and not among the rows the island draws.
    expect(markup.indexOf("<p ")).toBeGreaterThan(markup.lastIndexOf("</ol>"));
    expect(seen.island).toHaveLength(1);
    expect(JSON.stringify(Object.keys(seen.island[0] ?? {}))).not.toContain("feedSource");
  });

  it("is drawn under a folded list too, after the dates behind the fold", () => {
    const items = Array.from({ length: 14 }, (_, index) => synced(`G5vZ${String(index)}`, `2026-12-${String(10 + index).padStart(2, "0")}`, `Stadt ${String(index)}`));
    const markup = tabs(items);
    expect(markup).toContain("<details");
    expect(attributions(markup)).toEqual([LINE]);
    expect(markup.indexOf("<p ")).toBeGreaterThan(markup.lastIndexOf("</details>"));
  });

  it("is not drawn for own dates only, in one month or in several", () => {
    expect(attributions(tabs([own("2026-12-10", "Graz"), own("2026-12-12", "Wien")]))).toEqual([]);
    const months = tabs([own("2026-12-10", "Graz"), own("2027-01-12", "Wien")]);
    expect(months).toContain('role="tablist"');
    expect(attributions(months)).toEqual([]);
    expect(months).not.toContain("Ticketmaster");
  });

  it("names the provider in each language, isolated in <bdi>", () => {
    const items = [synced("G5vZ1", "2026-12-12", "Wien")];
    expect(attributions(tabs(items, "de"))).toEqual(["Termine von <bdi>Ticketmaster</bdi>"]);
    expect(attributions(tabs(items, "ar"))).toEqual(["المواعيد من <bdi>Ticketmaster</bdi>"]);
  });

  it("follows a merged page through the Poster: once for the block that holds the feed, none for the block with own dates", () => {
    const show = (id: string, date: string, city: string): FeedShow => ({ id, date, city, venue: "Arena", url: `https://www.ticketmaster.de/event/${id}`, status: "onsale" });
    const feed: EventFeed = { provider: "ticketmaster", id: "K8vZ9171Mila", items: [show("e1", "2026-12-12", "Wien"), show("e2", "2027-01-20", "Linz")], total: 2, syncedAt: "2026-12-06T06:00:00Z" };
    const base = { visible: true, highlight: false } as const;
    const blocks: Block[] = [
      { ...base, id: "tour", type: "events", title: "Tour", items: [own("2026-12-20", "Graz")], feed: { provider: "ticketmaster", id: "K8vZ9171Mila", name: "Mila Aurel" } },
      { ...base, id: "club", type: "events", title: "Club nights", items: [own("2026-12-28", "Bern")] },
    ];
    const page: Page = { profile: { username: "mila", displayName: "Mila Aurel", bio: "", avatar: { src: "sample:mila-hero", alt: "" }, verified: false, locale: "en" }, blocks };
    const markup = html(<PosterRenderer page={withEventFeeds(page, [feed], NOW)} theme={resolveCreatorTheme({ template: "nocturne" })} now={NOW} />);
    expect(attributions(markup)).toEqual([LINE]);
    expect(markup).toContain("Wien");
    expect(markup).toContain("Linz");
    // The line sits under the tour's dates, before the next block's.
    expect(markup.indexOf("<p class=\"mt-2 text-start")).toBeLessThan(markup.indexOf("Bern"));
    // Unmerged, the same page has no line.
    expect(attributions(html(<PosterRenderer page={page} theme={resolveCreatorTheme({ template: "nocturne" })} now={NOW} />))).toEqual([]);
  });
});

describe("an artist's block before its feed is merged (the team editors' preview, the dashboard's while feeds load)", () => {
  const base = { visible: true, highlight: false } as const;
  const ref = { provider: "ticketmaster", id: "K8vZ9171Mila", name: "Mila Aurel" } as const;
  const poster = (blocks: Block[]): string => {
    const page: Page = { profile: { username: "mila", displayName: "Mila Aurel", bio: "", avatar: { src: "sample:mila-hero", alt: "" }, verified: false, locale: "en" }, blocks };
    return html(<PosterRenderer page={page} theme={resolveCreatorTheme({ template: "nocturne" })} now={NOW} preview />);
  };

  it("draws no events section for a block that holds only the feed: no heading, no tabs, no empty list", () => {
    const markup = poster([{ ...base, id: "tour", type: "events", title: "Tourdaten Mila", items: [], feed: ref }]);
    expect(markup).not.toContain("data-events");
    expect(markup).not.toContain("Tourdaten Mila");
    expect(attributions(markup)).toEqual([]);
  });

  it("draws a block's own dates alone, with no provider line, until the feed's shows are merged in", () => {
    const markup = poster([{ ...base, id: "tour", type: "events", title: "Tourdaten Mila", items: [own("2026-12-20", "Graz")], feed: ref }]);
    expect(markup.match(/data-events=""/g)).toHaveLength(1);
    expect(markup).toContain("Tourdaten Mila");
    expect(markup).toContain("Graz");
    expect(attributions(markup)).toEqual([]);
  });
});

describe("tour dates beside a release's countdown (release countdown × tour dates, wave 1)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("draws both on one merged page: the synced dates with their provider line, and the music block's countdown", () => {
    const base = { visible: true, highlight: false } as const;
    const show: FeedShow = { id: "e1", date: "2026-12-12", city: "Wien", venue: "Arena", url: "https://www.ticketmaster.de/event/e1", status: "onsale" };
    const feed: EventFeed = { provider: "ticketmaster", id: "K8vZ9171Mila", items: [show], total: 1, syncedAt: "2026-12-06T06:00:00Z" };
    const blocks: Block[] = [
      { ...base, id: "tour", type: "events", title: "Tour", items: [own("2026-12-20", "Graz")], feed: { provider: "ticketmaster", id: "K8vZ9171Mila", name: "Mila Aurel" } },
      {
        ...base,
        highlight: true,
        id: "next",
        type: "music",
        title: "Mitternachtsblau",
        artist: "Mila Aurel",
        kind: "single",
        cover: { src: "sample:short-1", alt: "" },
        links: [{ platform: "spotify", url: "https://open.spotify.com/album/next" }],
        releaseDate: "2026-12-10",
      },
    ];
    const page: Page = { profile: { username: "mila", displayName: "Mila Aurel", bio: "", avatar: { src: "sample:mila-hero", alt: "" }, verified: false, locale: "de" }, blocks };
    const markup = html(<PosterRenderer page={withEventFeeds(page, [feed], NOW)} theme={resolveCreatorTheme({ template: "nocturne" })} now={NOW} />, "de");
    expect(attributions(markup)).toEqual(["Termine von <bdi>Ticketmaster</bdi>"]);
    expect(markup).toContain("Wien");
    expect(markup).toContain("Graz");
    expect(markup).toMatch(/<time datetime="2026-12-10" data-release="soon">Erscheint am 10\. Dez\. · noch 3 Tage<\/time>/i);
  });
});

describe("row keys", () => {
  // A matinee and an evening show in one city on one day, synced from one artist: two rows.
  const MATINEE = synced("G5vZ7a", "2026-12-12", "Wien", "15:00");
  const EVENING = synced("G5vZ7b", "2026-12-12", "Wien", "20:00");

  it("are distinct for two synced shows on one day in one city, in the server list", () => {
    const markup = tabs([own("2026-12-10", "Graz"), MATINEE, EVENING, own("2026-12-20", "Wien")]);
    expect(markup).not.toContain('role="tablist"');
    expect(markup.match(/<li>/g)).toHaveLength(4);
    expect(seen.rows).toEqual(["own:0", "ticketmaster:G5vZ7a", "ticketmaster:G5vZ7b", "own:3"]);
    expect(seen.repeated).toEqual([]);
  });

  it("are distinct in the island, which gets the same keys", () => {
    const markup = tabs([MATINEE, EVENING, own("2027-01-10", "Graz")]);
    expect(markup).toContain('role="tablist"');
    const rows = (seen.island[0]?.rows ?? []) as { key: string }[];
    expect(rows.map((row) => row.key)).toEqual(["ticketmaster:G5vZ7a", "ticketmaster:G5vZ7b", "own:2"]);
    expect(seen.rows).toEqual(["ticketmaster:G5vZ7a", "ticketmaster:G5vZ7b", "own:2"]);
    expect(seen.repeated).toEqual([]);
    expect(markup.match(/<li>/g)).toHaveLength(3);
  });

  it("stay distinct when a show is listed twice: the repeat is keyed by its position", () => {
    tabs([MATINEE, MATINEE, own("2027-01-10", "Graz")]);
    expect(seen.rows).toEqual(["ticketmaster:G5vZ7a", "own:1", "own:2"]);
    expect(seen.repeated).toEqual([]);
  });

  it("are positions for own dates, so two own shows on one day in one city stay two rows", () => {
    tabs([own("2026-12-12", "Wien", "15:00"), own("2026-12-12", "Wien", "20:00")], "de", false);
    expect(seen.rows).toEqual(["own:0", "own:1"]);
    expect(seen.repeated).toEqual([]);
  });
});

describe("a show the provider listed as not on sale (ADR 0104, follow-up \"An offsale state\")", () => {
  const base = { visible: true, highlight: false } as const;
  const show = (id: string, date: string, city: string, providerStatus?: FeedShow["providerStatus"]): FeedShow => ({
    id,
    date,
    city,
    venue: "Arena",
    url: `https://www.ticketmaster.de/event/${id}`,
    status: "onsale",
    ...(providerStatus ? { providerStatus } : {}),
  });
  const feed: EventFeed = {
    provider: "ticketmaster",
    id: "K8vZ9171Mila",
    items: [show("e1", "2026-12-12", "Wien", "offsale"), show("e2", "2026-12-14", "Linz"), show("e3", "2026-12-16", "Salzburg", "rescheduled")],
    total: 3,
    syncedAt: "2026-12-06T06:00:00Z",
  };
  const page = (locale: Locale): Page => ({
    profile: { username: "mila", displayName: "Mila Aurel", bio: "", avatar: { src: "sample:mila-hero", alt: "" }, verified: false, locale },
    blocks: [{ ...base, id: "tour", type: "events", title: "Tour", items: [own("2026-12-20", "Graz")], feed: { provider: "ticketmaster", id: "K8vZ9171Mila", name: "Mila Aurel" } }],
  });
  const poster = (locale: Locale) => html(<PosterRenderer page={withEventFeeds(page(locale), [feed], NOW)} theme={resolveCreatorTheme({ template: "nocturne" })} now={NOW} />, locale);
  /** Each drawn row, by its city. */
  const rows = (markup: string): Record<string, string> =>
    Object.fromEntries(
      [...markup.matchAll(/<li>([\s\S]*?)<\/li>/g)].flatMap(([, row = ""]) => {
        const city = ["Wien", "Linz", "Salzburg", "Graz"].find((name) => row.includes(name));
        return city ? [[city, row]] : [];
      }),
    );
  /** The names of the row's pictures (`<svg aria-label="…" role="img">`). */
  const named = (row: string | undefined): string[] => [...(row ?? "").matchAll(/<svg[^>]*aria-label="([^"]+)"[^>]*role="img"/g)].map((match) => match[1] ?? "");

  it("keeps the row a link to the show, with a neutral arrow named Details instead of the ticket badge", () => {
    const drawn = rows(poster("en"));
    expect(drawn.Wien).toMatch(/^<a href="https:\/\/www\.ticketmaster\.de\/event\/e1" class="[^"]*\bfocus-visible:/);
    expect(named(drawn.Wien)).toEqual([en.creator.events.details]);
    expect(drawn.Wien).not.toContain(en.creator.tickets);
    expect(drawn.Wien).not.toContain("bg-creator-accent");
    expect(drawn.Wien).toContain("border border-creator-line-strong text-creator-fg");
    // Every other row, synced (a rescheduled one too) or own, still promises tickets.
    for (const city of ["Linz", "Salzburg", "Graz"]) expect(named(drawn[city]), city).toEqual([en.creator.tickets]);
  });

  it("says nothing about stock, a sale date or the provider's word on the page", () => {
    const markup = poster("en");
    for (const word of [en.creator.soldOut, en.creator.fewLeft, "offsale", "rescheduled", "not on sale", "line-through"]) expect(markup, word).not.toContain(word);
  });

  it("names the arrow in German and Arabic, the Arabic arrow mirrored", () => {
    expect(named(rows(poster("de")).Wien)).toEqual(["Mehr Infos"]);
    const arabic = rows(poster("ar")).Wien ?? "";
    expect(named(arabic)).toEqual(["التفاصيل"]);
    expect(arabic).toContain('data-icon-dir="mirror"');
  });

  it("draws a row without the mark byte for byte as before", () => {
    const plain = feed.items.map(({ providerStatus: _word, ...rest }) => rest);
    const before = rows(html(<PosterRenderer page={withEventFeeds(page("en"), [{ ...feed, items: plain }], NOW)} theme={resolveCreatorTheme({ template: "nocturne" })} now={NOW} />));
    const after = rows(poster("en"));
    for (const city of ["Linz", "Salzburg", "Graz"]) expect(after[city], city).toBe(before[city]);
    expect(after.Wien).not.toBe(before.Wien);
  });
});
