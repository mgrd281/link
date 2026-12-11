import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  afterConnect,
  feedHolder,
  feedKey,
  feedView,
  hasFeedBlock,
  isBlankShow,
  namedFeeds,
  promisesTickets,
  prunedHidden,
  sameShow,
  withEventFeeds,
  withFeed,
  withoutBlankShows,
  withoutStoredSources,
  type EventFeed,
  type FeedShow,
} from "../src/event-feeds";
import { blocksShownNow } from "../src/events";
import * as FeedSource from "../src/feed-source";
import * as root from "../src/index";
import { EVENT_FEED_HIDDEN_MAX, MAX_EVENT_DATES } from "../src/rules";
import { blockSchema, pageSchema, type Block, type BlockOf, type Page } from "../src/schema";

/** ADR 0104: one artist's Ticketmaster dates joined with an events block's own dates. All fixtures are fictional. */

type Events = BlockOf<"events">;
type Show = Events["items"][number];

/** Noon UTC on 1 March 2027: 27 and 28 February have ended everywhere on Earth, 1 March has not (ADR 0097). */
const NOW = new Date("2027-03-01T12:00:00Z");
const REF = { provider: "ticketmaster", id: "K8vZ917Gku7", name: "Nachtfalter" } as const;

let ownCount = 0;
const own = (date: string, city: string, extra: Partial<Show> = {}): Show => ({
  date,
  city,
  venue: "Werk 2",
  url: `https://tickets.example.com/own/${String((ownCount += 1))}`,
  status: "onsale",
  ...extra,
});
const synced = (id: string, date: string, city: string, extra: Partial<FeedShow> = {}): FeedShow => ({
  id,
  date,
  city,
  venue: "Halle am Fluss",
  url: `https://www.ticketmaster.de/event/${id}`,
  status: "onsale",
  timezone: "Europe/Berlin",
  country: "DE",
  ...extra,
});
const feedOf = (items: readonly FeedShow[], extra: Partial<EventFeed> = {}): EventFeed => ({
  provider: "ticketmaster",
  id: REF.id,
  items,
  total: items.length,
  syncedAt: "2027-03-01T06:00:00Z",
  ...extra,
});
const events = (items: Show[], feed: Events["feed"] | null = REF, extra: Partial<Events> = {}): Events => ({
  id: "tour",
  type: "events",
  visible: true,
  highlight: false,
  ...(feed ? { feed } : {}),
  items,
  ...extra,
});
const blank: Show = { date: "", city: "", venue: "", url: "", status: "onsale" };
const days = (count: number, from: string) =>
  Array.from({ length: count }, (_, index) => new Date(Date.parse(`${from}T00:00:00Z`) + index * 86_400_000).toISOString().slice(0, 10));
const summary = (block: Events) => block.items.map((item) => `${item.date} ${item.time ?? "--:--"} ${item.city}${item.source ? ` <${item.source.id}>` : ""}`);

describe("withFeed", () => {
  it("returns a block without a feed as it is: own items unchanged and in their order", () => {
    const block = events([own("2027-05-01", "Köln"), own("2027-02-01", "Wien"), own("2027-04-01", "Leipzig")], null);
    expect(withFeed(block, feedOf([synced("G1", "2027-03-10", "Berlin")]), NOW)).toBe(block);
    expect(withFeed(block, undefined, NOW)).toBe(block);
  });

  it("merges in date and time order, own first on a tie, each synced show carrying its source", () => {
    const block = events([own("2027-04-10", "Köln", { time: "20:00" }), own("2027-03-20", "Leipzig")]);
    const feed = feedOf([
      synced("G1", "2027-03-15", "Wien", { time: "19:00", name: "Nachtfalter im Hafen" }),
      synced("G2", "2027-03-20", "Berlin", { time: "18:00" }),
      synced("G3", "2027-04-10", "Hamburg", { time: "20:00" }),
    ]);
    const merged = withFeed(block, feed, NOW);
    expect(summary(merged)).toEqual([
      "2027-03-15 19:00 Wien <G1>",
      "2027-03-20 --:-- Leipzig",
      "2027-03-20 18:00 Berlin <G2>",
      "2027-04-10 20:00 Köln",
      "2027-04-10 20:00 Hamburg <G3>",
    ]);
    // A synced show becomes an item: its id, time zone and country stay out of the page.
    expect(merged.items[0]).toEqual({
      date: "2027-03-15",
      city: "Wien",
      venue: "Halle am Fluss",
      url: "https://www.ticketmaster.de/event/G1",
      status: "onsale",
      name: "Nachtfalter im Hafen",
      time: "19:00",
      source: { provider: "ticketmaster", id: "G1" },
    });
    expect(merged.feed).toEqual(REF);
    expect(blockSchema.safeParse(merged).success).toBe(true);
  });

  it("keeps the owner's order among own shows of one day and time", () => {
    const first = own("2027-03-20", "Leipzig", { name: "Matinee" });
    const second = own("2027-03-20", "Leipzig", { name: "Abend" });
    const merged = withFeed(events([first, second]), feedOf([synced("G1", "2027-03-20", "Dresden")]), NOW);
    expect(merged.items.map((item) => item.name ?? item.city)).toEqual(["Matinee", "Abend", "Dresden"]);
  });

  it("leaves out the shows the owner hid", () => {
    const block = events([], { ...REF, hidden: ["G2"] });
    const merged = withFeed(block, feedOf([synced("G1", "2027-03-15", "Wien"), synced("G2", "2027-03-16", "Graz")]), NOW);
    expect(summary(merged)).toEqual(["2027-03-15 --:-- Wien <G1>"]);
  });

  it("leaves out a synced show whose ticket address an own show has (www, trailing slash, query and hash aside)", () => {
    const mine = own("2027-03-15", "Wien", { url: "https://www.ticketmaster.de/event/X/" });
    const feed = feedOf([synced("X", "2027-03-15", "Vienna", { url: "https://ticketmaster.de/event/X?utm=1#tickets" }), synced("Y", "2027-03-16", "Graz")]);
    expect(summary(withFeed(events([mine]), feed, NOW))).toEqual(["2027-03-15 --:-- Wien", "2027-03-16 --:-- Graz <Y>"]);
  });

  it("leaves out a synced show on an own show's day in the same city (case and accents folded)", () => {
    const feed = feedOf([
      synced("A", "2027-05-01", "munchen"),
      synced("B", "2027-05-01", "  MÜNCHEN "),
      synced("C", "2027-05-01", "Augsburg"),
      synced("D", "2027-05-02", "München"),
    ]);
    expect(summary(withFeed(events([own("2027-05-01", "München")]), feed, NOW))).toEqual([
      "2027-05-01 --:-- München",
      "2027-05-01 --:-- Augsburg <C>",
      "2027-05-02 --:-- München <D>",
    ]);
  });

  it("leaves out shows that have ended, own and synced", () => {
    const block = events([own("2027-02-28", "Leipzig"), own("2027-03-01", "Halle")]);
    const feed = feedOf([synced("A", "2027-02-27", "Wien"), synced("B", "2027-02-28", "Graz"), synced("C", "2027-03-01", "Linz")]);
    expect(summary(withFeed(block, feed, NOW))).toEqual(["2027-03-01 --:-- Halle", "2027-03-01 --:-- Linz <C>"]);
  });

  it("leaves out a synced show when its day has ended at the venue, not 36 hours after", () => {
    // At noon UTC on 1 March 2027 the 1st is over in Kiritimati (UTC+14, since 10:00 UTC) and still running in Los
    // Angeles; the 28th ends in UTC−12 (Etc/GMT+12) at exactly this instant. Without a zone a show keeps ADR 0097's rule.
    const feed = feedOf([
      synced("KI", "2027-03-01", "Kiritimati", { timezone: "Pacific/Kiritimati", country: "KI" }),
      synced("LA", "2027-03-01", "Los Angeles", { timezone: "America/Los_Angeles", country: "US" }),
      synced("W12", "2027-02-28", "Baker", { timezone: "Etc/GMT+12", country: "UM" }),
      synced("NZ", "2027-03-01", "Nirgendwo", { timezone: undefined }),
    ]);
    expect(summary(withFeed(events([]), feed, NOW))).toEqual(["2027-03-01 --:-- Los Angeles <LA>", "2027-03-01 --:-- Nirgendwo <NZ>"]);
    expect(summary(withFeed(events([]), feed, new Date(NOW.getTime() - 1)))).toEqual([
      "2027-02-28 --:-- Baker <W12>",
      "2027-03-01 --:-- Los Angeles <LA>",
      "2027-03-01 --:-- Nirgendwo <NZ>",
    ]);
    expect(summary(withFeed(events([]), feed, new Date("2027-03-01T09:59:59.999Z")))).toContain("2027-03-01 --:-- Kiritimati <KI>");
  });

  it("keeps an own show on the day and in the city of a synced show that ended at its venue, and marks no duplicate", () => {
    const block = events([own("2027-03-01", "Kiritimati")]);
    const feed = feedOf([synced("KI", "2027-03-01", "Kiritimati", { timezone: "Pacific/Kiritimati", country: "KI" }), synced("S1", "2027-03-15", "Wien")]);
    expect(summary(withFeed(block, feed, NOW))).toEqual(["2027-03-01 --:-- Kiritimati", "2027-03-15 --:-- Wien <S1>"]);
    const view = feedView(block, feed, NOW);
    expect([...view.shown, ...view.hidden, ...view.duplicates].map((show) => show.id)).toEqual(["S1"]);
    expect(view.capped).toBe(0);
    // An hour earlier the synced show was still on and the own one stood in for it.
    expect(feedView(block, feed, new Date("2027-03-01T09:00:00Z")).duplicates.map((show) => show.id)).toEqual(["KI"]);
  });

  it("puts no zone into the merged items, so the visitors' second trim (36 hours) never brings a show back", () => {
    const feed = feedOf([
      synced("KI", "2027-03-01", "Kiritimati", { timezone: "Pacific/Kiritimati", country: "KI" }),
      synced("LA", "2027-03-01", "Los Angeles", { timezone: "America/Los_Angeles", country: "US" }),
    ]);
    const page: Page = { profile: { username: "nachtfalter", displayName: "Nachtfalter", bio: "", avatar: { src: "none:", alt: "" }, locale: "de", verified: false }, blocks: [events([])] };
    const merged = withEventFeeds(page, [feed], NOW);
    const block = merged.blocks[0] as Events;
    expect(block.items.every((item) => !("timezone" in item))).toBe(true);
    expect(summary(block)).toEqual(["2027-03-01 --:-- Los Angeles <LA>"]);
    const shown = blocksShownNow(merged.blocks, NOW);
    expect(summary(shown[0] as Events)).toEqual(["2027-03-01 --:-- Los Angeles <LA>"]);
    // Later the same day in Los Angeles, the block is gone with its last show.
    expect(blocksShownNow(withEventFeeds(page, [feed], new Date("2027-03-02T08:00:00Z")).blocks, new Date("2027-03-02T08:00:00Z"))).toEqual([]);
  });

  it("takes a show the feed lists twice once", () => {
    const show = synced("A", "2027-03-15", "Wien");
    expect(withFeed(events([]), feedOf([show, { ...show, city: "Graz" }]), NOW).items).toHaveLength(1);
  });

  it("shows at most MAX_EVENT_DATES dates: the next ones, own and synced together", () => {
    const ownShows = days(30, "2027-03-02").map((date, index) => own(date, `Stadt ${String(index)}`, { time: "20:00" }));
    const feed = feedOf(days(120, "2027-03-02").map((date, index) => synced(`S${String(index)}`, date, `Ort ${String(index)}`, { time: "21:00" })), { total: 140 });
    const merged = withFeed(events(ownShows), feed, NOW);
    expect(merged.items).toHaveLength(MAX_EVENT_DATES);
    // Thirty own and thirty synced dates on the first thirty days, then forty synced ones.
    expect(merged.items.filter((item) => item.source === undefined)).toHaveLength(30);
    expect(merged.items.at(-1)?.date).toBe(days(70, "2027-03-02").at(-1));
    expect(blockSchema.safeParse(merged).success).toBe(true);
    expect(feedView(events(ownShows), feed, NOW)).toMatchObject({ capped: 50 });
    expect(withFeed(merged, feed, NOW)).toEqual(merged);
  });

  it("is idempotent on its own output", () => {
    const block = events([own("2027-04-10", "Köln", { time: "20:00" }), own("2027-05-01", "München"), own("2027-02-01", "Wien")], { ...REF, hidden: ["G4"] });
    const feed = feedOf([
      synced("G1", "2027-03-15", "Wien", { time: "19:00" }),
      synced("G2", "2027-05-01", "Munchen"),
      synced("G3", "2027-04-10", "Hamburg", { time: "20:00" }),
      synced("G4", "2027-04-11", "Bremen"),
    ]);
    const once = withFeed(block, feed, NOW);
    expect(withFeed(once, feed, NOW)).toEqual(once);
    expect(withFeed(withFeed(once, feed, NOW), feed, NOW)).toEqual(once);
  });

  it("applies no feed of another provider or artist, and drops what an earlier merge put in", () => {
    const block = events([own("2027-03-20", "Leipzig")]);
    const merged = withFeed(block, feedOf([synced("G1", "2027-03-15", "Wien")]), NOW);
    expect(merged.items).toHaveLength(2);
    const other = feedOf([synced("Z9", "2027-03-16", "Graz")], { id: "OTHER1" });
    expect(withFeed(block, other, NOW)).toBe(block);
    expect(withFeed(merged, other, NOW).items).toEqual(block.items);
    expect(withFeed(merged, undefined, NOW).items).toEqual(block.items);
  });

  it("gives a block with no own show and no upcoming synced one no items", () => {
    expect(withFeed(events([]), feedOf([synced("A", "2027-02-01", "Wien")]), NOW).items).toEqual([]);
    expect(withFeed(events([]), feedOf([]), NOW).items).toEqual([]);
    expect(withFeed(events([]), undefined, NOW).items).toEqual([]);
  });
});

describe("withEventFeeds", () => {
  const profile = { username: "nachtfalter", displayName: "Nachtfalter", bio: "", avatar: { src: "none:", alt: "" }, locale: "de" as const, verified: false };
  const link: Block = { id: "shop", type: "link", title: "Merch", url: "https://shop.example.com", visible: true, highlight: false };
  const feed = feedOf([synced("G1", "2027-03-15", "Wien"), synced("G2", "2027-03-16", "Graz")]);

  it("touches events blocks only, and returns the page as it is when no block names a feed", () => {
    const plain = events([own("2027-03-20", "Leipzig")], null, { id: "plain" });
    const page: Page = { profile, blocks: [link, plain] };
    expect(withEventFeeds(page, [feed], NOW)).toBe(page);
    const connected = events([own("2027-03-20", "Leipzig")]);
    const merged = withEventFeeds({ profile, blocks: [link, plain, connected] }, [feed], NOW);
    expect(merged.blocks[0]).toBe(link);
    expect(merged.blocks[1]).toBe(plain);
    expect(summary(merged.blocks[2] as Events)).toEqual(["2027-03-15 --:-- Wien <G1>", "2027-03-16 --:-- Graz <G2>", "2027-03-20 --:-- Leipzig"]);
    expect(pageSchema.safeParse(merged).success).toBe(true);
  });

  it("gives two blocks that name one feed its dates once: the first shows them, the second only its own", () => {
    const first = events([own("2027-03-20", "Leipzig")], REF, { id: "first" });
    const copy = events([own("2027-03-21", "Halle")], REF, { id: "copy" });
    const merged = withEventFeeds({ profile, blocks: [first, link, copy] }, [feed], NOW);
    expect(summary(merged.blocks[0] as Events)).toEqual(["2027-03-15 --:-- Wien <G1>", "2027-03-16 --:-- Graz <G2>", "2027-03-20 --:-- Leipzig"]);
    expect(merged.blocks[2]).toBe(copy);
    expect(feedHolder([first, link, copy], REF, NOW)).toBe("first");
  });

  it("lets the next shown block take the dates when the first one is switched off or not yet due", () => {
    const off = events([own("2027-03-20", "Leipzig")], REF, { id: "off", visible: false });
    const later = events([own("2027-03-20", "Leipzig")], REF, { id: "later", schedule: { from: "2027-06-01T00:00:00Z" } });
    const shown = events([], REF, { id: "shown" });
    const merged = withEventFeeds({ profile, blocks: [off, later, shown] }, [feed], NOW);
    expect(merged.blocks[0]).toBe(off);
    expect(merged.blocks[1]).toBe(later);
    expect((merged.blocks[2] as Events).items.map((item) => item.source?.id)).toEqual(["G1", "G2"]);
  });

  it("never lets a synced show say few left or sold out: every item with a source is on sale, own items keep theirs", () => {
    // A feed whose rows claim inventory (a provider's or the demo's): the page still says nothing about what is left.
    const claims = feedOf([synced("G1", "2027-03-15", "Wien", { status: "few" }), synced("G2", "2027-03-16", "Graz", { status: "soldout" }), synced("G3", "2027-03-17", "Linz")]);
    const block = events([own("2027-03-20", "Leipzig", { status: "soldout" }), own("2027-03-21", "Halle", { status: "few" })]);
    const merged = withEventFeeds({ profile, blocks: [block] }, [claims], NOW).blocks[0] as Events;
    const fromFeed = merged.items.filter((item) => item.source !== undefined);
    expect(fromFeed.map((item) => [item.source?.id, item.status])).toEqual([
      ["G1", "onsale"],
      ["G2", "onsale"],
      ["G3", "onsale"],
    ]);
    expect(merged.items.filter((item) => item.source === undefined).map((item) => [item.city, item.status])).toEqual([
      ["Leipzig", "soldout"],
      ["Halle", "few"],
    ]);
    // Every synced row keeps its ticket link, as a show on sale does.
    expect(fromFeed.every((item) => item.url.startsWith("https://www.ticketmaster.de/event/"))).toBe(true);
  });

  it("matches feeds by provider and id, and leaves a block whose feed is missing with its own dates", () => {
    const other = events([own("2027-03-22", "Jena")], { provider: "ticketmaster", id: "OTHER1", name: "Andere" }, { id: "other" });
    const merged = withEventFeeds({ profile, blocks: [events([own("2027-03-20", "Leipzig")]), other] }, [feed], NOW);
    expect((merged.blocks[0] as Events).items).toHaveLength(3);
    expect(merged.blocks[1]).toBe(other);
  });
});

describe("namedFeeds and feedHolder", () => {
  const second = { provider: "ticketmaster", id: "Z1", name: "Falterchor" } as const;

  it("list the named feeds once each, in page order", () => {
    const blocks: Block[] = [events([], second, { id: "a" }), events([own("2027-03-20", "Leipzig")], null, { id: "b" }), events([], REF, { id: "c" }), events([], REF, { id: "d" })];
    expect(namedFeeds(blocks)).toEqual([
      { provider: "ticketmaster", id: "Z1" },
      { provider: "ticketmaster", id: REF.id },
    ]);
    expect(namedFeeds([])).toEqual([]);
  });

  it("name the first shown block that names the feed, or none", () => {
    const blocks: Block[] = [events([], second, { id: "a" }), events([], REF, { id: "b" }), events([], REF, { id: "c" })];
    expect(feedHolder(blocks, REF, NOW)).toBe("b");
    expect(feedHolder(blocks, second, NOW)).toBe("a");
    expect(feedHolder(blocks, { provider: "ticketmaster", id: "nobody" }, NOW)).toBeNull();
    expect(feedHolder([events([], REF, { visible: false })], REF, NOW)).toBeNull();
  });

  it("are re-exported with the rules' feedKey and hasFeedBlock, and none of this is in the package's index", () => {
    expect(feedKey(REF)).toBe(`ticketmaster:${REF.id}`);
    expect(hasFeedBlock([events([], REF)])).toBe(true);
    const lazy = ["withFeed", "withEventFeeds", "feedView", "afterConnect", "namedFeeds", "feedHolder", "feedShowEnd", "feedShowEnded", "venueDayEnd", "venueZone", "promisesTickets"];
    for (const name of [...lazy, "EARLIEST_END_HOURS", "VENUE_ZONE_PATTERN"]) expect(Object.keys(root)).not.toContain(name);
  });
});

describe("withoutStoredSources", () => {
  it("removes `source` from stored items and keeps the items", () => {
    const forged = own("2027-03-20", "Leipzig", { source: { provider: "ticketmaster", id: "G1" } });
    const block = events([forged, own("2027-03-21", "Halle")], null);
    const clean = withoutStoredSources(block) as Events;
    expect(clean.items).toHaveLength(2);
    expect(clean.items.some((item) => "source" in item)).toBe(false);
    expect(clean.items[0]).toMatchObject({ date: "2027-03-20", city: "Leipzig" });
  });

  it("returns other blocks, and events blocks without a stored source, as they are", () => {
    const plain = events([own("2027-03-20", "Leipzig")]);
    expect(withoutStoredSources(plain)).toBe(plain);
    const text: Block = { id: "t", type: "text", text: "Hallo", visible: true, highlight: false };
    expect(withoutStoredSources(text)).toBe(text);
  });
});

describe("feedView", () => {
  it("sorts the feed's upcoming shows into shown, hidden and duplicates", () => {
    const block = events([own("2027-05-01", "München")], { ...REF, hidden: ["H1", "GONE"] });
    const feed = feedOf([synced("S1", "2027-03-15", "Wien"), synced("H1", "2027-03-16", "Graz"), synced("D1", "2027-05-01", "Munchen"), synced("E1", "2027-02-01", "Linz")]);
    const view = feedView(block, feed, NOW);
    expect(view.shown.map((show) => show.id)).toEqual(["S1"]);
    expect(view.hidden.map((show) => show.id)).toEqual(["H1"]);
    expect(view.duplicates.map((show) => show.id)).toEqual(["D1"]);
    expect(view.capped).toBe(0);
  });

  it("is empty without the block's own feed", () => {
    const empty = { shown: [], hidden: [], duplicates: [], capped: 0 };
    expect(feedView(events([]), undefined, NOW)).toEqual(empty);
    expect(feedView(events([]), feedOf([synced("S1", "2027-03-15", "Wien")], { id: "OTHER1" }), NOW)).toEqual(empty);
    expect(feedView(events([own("2027-03-20", "Leipzig")], null), feedOf([synced("S1", "2027-03-15", "Wien")]), NOW)).toEqual(empty);
  });
});

describe("sameShow", () => {
  const show = { date: "2027-03-15", city: "Wien", url: "https://www.ticketmaster.de/event/X" };

  it("matches by ticket address, whatever the scheme, www, trailing slash, query or hash", () => {
    expect(sameShow({ date: "", city: "", url: "http://ticketmaster.de/event/X/?utm_source=ig#top" }, show)).toBe(true);
    expect(sameShow({ date: "", city: "", url: "https://www.ticketmaster.de/event/Y" }, show)).toBe(false);
    expect(sameShow({ date: "", city: "", url: "https://www.ticketmaster.com/event/X" }, show)).toBe(false);
    expect(sameShow({ date: "", city: "", url: "" }, { ...show, url: "" })).toBe(false);
    expect(sameShow({ date: "", city: "", url: "mailto:a@example.com" }, { ...show, url: "mailto:a@example.com" })).toBe(false);
  });

  it("matches by day and folded city", () => {
    expect(sameShow({ date: "2027-03-15", city: "WIEN ", url: "https://tickets.example.com/1" }, show)).toBe(true);
    expect(sameShow({ date: "2027-03-15", city: "Düsseldorf", url: "" }, { ...show, city: "Dusseldorf" })).toBe(true);
    expect(sameShow({ date: "2027-03-15", city: "Gießen", url: "" }, { ...show, city: "Giessen" })).toBe(true);
    expect(sameShow({ date: "2027-03-16", city: "Wien", url: "" }, show)).toBe(false);
    expect(sameShow({ date: "", city: "Wien", url: "" }, { ...show, date: "" })).toBe(false);
    expect(sameShow({ date: "2027-03-15", city: "", url: "" }, { ...show, city: "" })).toBe(false);
  });
});

describe("afterConnect", () => {
  const hintUrl = "https://www.ticketmaster.de/artist/nachtfalter-tickets/123456";
  const listed = synced("L1", "2027-03-15", "Wien", { url: "https://www.ticketmaster.de/event/L1" });
  const feed = { ...feedOf([listed, synced("L2", "2027-03-16", "Graz")]), name: "Nachtfalter" };

  it("sets the feed and drops the rows that are not shows, counting the pasted links it takes over", () => {
    const keptUnlisted = { ...blank, url: "https://www.ticketmaster.de/event/NOT-LISTED" };
    const keptDated = own("2027-04-01", "Leipzig", { url: "https://www.ticketmaster.de/event/L1" });
    const keptCity = { ...blank, city: "Wien", url: "https://www.ticketmaster.de/event/L1" };
    const keptVenue = { ...blank, venue: "Arena", url: hintUrl };
    const block = events(
      [blank, { ...blank, url: hintUrl }, { ...blank, url: "https://ticketmaster.de/event/L1/?utm_source=x" }, keptUnlisted, keptDated, keptCity, keptVenue],
      null,
    );
    const { block: next, takenOver } = afterConnect(block, feed, { url: hintUrl });
    expect(next.feed).toEqual({ provider: "ticketmaster", id: REF.id, name: "Nachtfalter" });
    expect(next.items).toEqual([keptUnlisted, keptDated, keptCity, keptVenue]);
    expect(takenOver).toBe(2);
  });

  it("takes over no hinted row without a hint, and saves a new block's single blank row away", () => {
    const pasted = { ...blank, url: hintUrl };
    const { block: next, takenOver } = afterConnect(events([pasted], null), feed);
    expect(next.items).toEqual([pasted]);
    expect(takenOver).toBe(0);
    const fresh = afterConnect(events([blank], null), feed);
    expect(fresh.block.items).toEqual([]);
    expect(fresh.takenOver).toBe(0);
    expect(blockSchema.safeParse(fresh.block).success).toBe(true);
  });

  it("keeps the hidden shows the feed still lists when the same artist is connected again, and drops them for another", () => {
    const again = afterConnect(events([], { ...REF, hidden: ["L2", "GONE"] }), feed);
    expect(again.block.feed).toEqual({ ...REF, hidden: ["L2"] });
    const other = afterConnect(events([], { provider: "ticketmaster", id: "OTHER1", name: "Andere", hidden: ["L2"] }), feed);
    expect(other.block.feed).toEqual(REF);
  });

  it("stores the artist's name trimmed and within 120 characters, and the id when there is none", () => {
    expect(afterConnect(events([], null), { ...feed, name: "  Nachtfalter  " }).block.feed?.name).toBe("Nachtfalter");
    expect(afterConnect(events([], null), { ...feed, name: "N".repeat(130) }).block.feed?.name).toHaveLength(120);
    expect(afterConnect(events([], null), { ...feed, name: `${"N".repeat(119)}😀` }).block.feed?.name).toBe("N".repeat(119));
    expect(afterConnect(events([], null), { ...feed, name: "   " }).block.feed?.name).toBe(REF.id);
    expect(blockSchema.safeParse(afterConnect(events([], null), { ...feed, name: "N".repeat(130) }).block).success).toBe(true);
  });
});

describe("blank rows", () => {
  it("are rows with nothing in them; a url alone is something", () => {
    expect(isBlankShow(blank)).toBe(true);
    expect(isBlankShow({ ...blank, city: "  ", name: "", time: "" })).toBe(true);
    expect(isBlankShow({ ...blank, url: "https://tickets.example.com/1" })).toBe(false);
    expect(isBlankShow({ ...blank, date: "2027-03-15" })).toBe(false);
    expect(isBlankShow({ ...blank, venue: "Werk 2" })).toBe(false);
    expect(isBlankShow({ ...blank, name: "Matinee" })).toBe(false);
    expect(isBlankShow({ ...blank, time: "20:00" })).toBe(false);
    expect(isBlankShow({ ...blank, image: { src: "https://media.example.com/a.jpg", alt: "" } })).toBe(false);
  });

  it("leave a block with a feed, and stay in a block without one", () => {
    const dated = own("2027-03-20", "Leipzig");
    const connected = events([blank, dated, { ...blank }]);
    expect(withoutBlankShows(connected).items).toEqual([dated]);
    const plain = events([blank, dated], null);
    expect(withoutBlankShows(plain)).toBe(plain);
    const clean = events([dated]);
    expect(withoutBlankShows(clean)).toBe(clean);
  });
});

describe("prunedHidden", () => {
  const feed = feedOf([synced("A", "2027-03-15", "Wien"), synced("B", "2027-03-16", "Graz"), synced("C", "2027-03-17", "Linz")]);

  it("hides and shows a show, keeping only ids the feed still lists", () => {
    expect(prunedHidden(undefined, feed, { id: "A", hide: true })).toEqual(["A"]);
    expect(prunedHidden(["A", "GONE"], feed, { id: "B", hide: true })).toEqual(["A", "B"]);
    expect(prunedHidden(["A", "B", "GONE"], feed, { id: "A", hide: false })).toEqual(["B"]);
    expect(prunedHidden(["A"], feed, { id: "A", hide: true })).toEqual(["A"]);
  });

  it("answers undefined when nothing is left, and never hides an id the feed does not list", () => {
    expect(prunedHidden(["A"], feed, { id: "A", hide: false })).toBeUndefined();
    expect(prunedHidden(["GONE"], feed, { id: "B", hide: false })).toBeUndefined();
    expect(prunedHidden(undefined, feed, { id: "NOT-LISTED", hide: true })).toBeUndefined();
  });

  it("stays within EVENT_FEED_HIDDEN_MAX when every show of a full feed is hidden", () => {
    const full = feedOf(days(MAX_EVENT_DATES, "2027-03-02").map((date, index) => synced(`F${String(index)}`, date, "Wien")));
    let hidden: string[] | undefined = ["OLD1", "OLD2"];
    for (const show of full.items) hidden = prunedHidden(hidden, full, { id: show.id, hide: true });
    expect(hidden).toHaveLength(MAX_EVENT_DATES);
    expect(hidden?.length).toBeLessThanOrEqual(EVENT_FEED_HIDDEN_MAX);
    expect(blockSchema.safeParse(events([], { ...REF, ...(hidden ? { hidden } : {}) })).success).toBe(true);
    expect(withFeed(events([], { ...REF, ...(hidden ? { hidden } : {}) }), full, NOW).items).toEqual([]);
  });
});

describe("the provider's word (ADR 0104, follow-up \"An offsale state\")", () => {
  const feed = feedOf([
    synced("G1", "2027-03-15", "Wien", { providerStatus: "offsale" }),
    synced("G2", "2027-03-16", "Graz", { providerStatus: "rescheduled" }),
    synced("G3", "2027-03-17", "Linz"),
  ]);
  const merged = withFeed(events([own("2027-03-20", "Leipzig")]), feed, NOW);

  it("marks only a show the provider listed as not on sale, and keeps it on sale with its link", () => {
    expect(merged.items.map((item) => [item.city, item.status, item.source])).toEqual([
      ["Wien", "onsale", { provider: "ticketmaster", id: "G1", offsale: true }],
      ["Graz", "onsale", { provider: "ticketmaster", id: "G2" }],
      ["Linz", "onsale", { provider: "ticketmaster", id: "G3" }],
      ["Leipzig", "onsale", undefined],
    ]);
    expect(merged.items[0]?.url).toBe("https://www.ticketmaster.de/event/G1");
    // The provider's word itself never reaches a page.
    for (const item of merged.items) expect(item).not.toHaveProperty("providerStatus");
    // Idempotent on its own output: the marked row is merged anew, not kept as an own one.
    expect(withFeed(merged, feed, NOW)).toEqual(merged);
  });

  it("promises tickets on every row but a sold-out one and one the provider listed as not on sale", () => {
    expect(merged.items.map((item) => promisesTickets(item))).toEqual([false, true, true, true]);
    expect(promisesTickets(own("2027-03-20", "Leipzig", { status: "few" }))).toBe(true);
    expect(promisesTickets(own("2027-03-20", "Leipzig", { status: "soldout" }))).toBe(false);
  });

  it("lives in its own small subpath, which the Poster and stored-page screens import instead of the merge", () => {
    const read = (path: string): string => readFileSync(new URL(path, import.meta.url), "utf8");
    // Re-exported here as the same functions.
    expect(promisesTickets).toBe(FeedSource.promisesTickets);
    expect(withoutStoredSources).toBe(FeedSource.withoutStoredSources);
    // Nothing imported at runtime: drawing code that needs the mark never carries the merge or its rules.
    const imports = [...read("../src/feed-source.ts").matchAll(/^import .*$/gm)].map((match) => match[0]);
    expect(imports).toEqual(['import type { Block, BlockOf } from "./schema";']);
    const pkg = JSON.parse(read("../package.json")) as { exports: Record<string, string> };
    expect(pkg.exports["./feed-source"]).toBe("./src/feed-source.ts");
    expect(read("../src/index.ts")).not.toMatch(/feed-source/);
    for (const name of ["promisesTickets", "withoutStoredSources"]) expect(Object.keys(root)).not.toContain(name);
  });

  it("drops a stored mark: a parse strips `offsale`, withoutStoredSources the whole stored source", () => {
    const stored = { ...events([own("2027-03-20", "Leipzig")], null), items: [{ ...own("2027-03-20", "Leipzig"), source: { provider: "ticketmaster", id: "G1", offsale: true } }] };
    const parsed = blockSchema.parse(stored) as Events;
    expect(parsed.items[0]?.source).toEqual({ provider: "ticketmaster", id: "G1" });
    const page = pageSchema.parse({ profile: { username: "nachtfalter", displayName: "Nachtfalter", bio: "", avatar: { src: "none:", alt: "" }, locale: "de", verified: false }, blocks: [stored] });
    expect((page.blocks[0] as Events).items[0]?.source).toEqual({ provider: "ticketmaster", id: "G1" });
    // Even unparsed, the mark goes with the stored source, so a stored row always promises tickets as its status says.
    const clean = withoutStoredSources(stored as Events) as Events;
    expect(clean.items[0]).not.toHaveProperty("source");
    expect(promisesTickets(clean.items[0] ?? own("", ""))).toBe(true);
  });

  it("names the own entry's day for a duplicate matched by its ticket address on another day", () => {
    const address = "https://www.ticketmaster.de/event/M1";
    const moved = synced("M1", "2027-03-25", "Wien", { providerStatus: "rescheduled" });
    const view = (items: Show[]) => feedView(events(items), feedOf([moved]), NOW);
    expect(view([own("2027-03-20", "Wien", { url: address })]).ownDates).toEqual(new Map([["M1", "2027-03-20"]]));
    // The same address on the same day, a second own row on the new day, the same day and city, or an undated row: no other day.
    expect(view([own("2027-03-25", "Graz", { url: address })]).ownDates).toBeUndefined();
    expect(view([own("2027-03-20", "Wien", { url: address }), own("2027-03-25", "Wien", { url: `${address}/` })]).ownDates).toBeUndefined();
    expect(view([own("2027-03-20", "Linz", { url: address }), own("2027-03-25", "Wien")]).ownDates).toBeUndefined();
    expect(view([own("", "", { url: address })]).ownDates).toBeUndefined();
    expect(view([own("", "", { url: address })]).duplicates.map((show) => show.id)).toEqual(["M1"]);
    // The first own row with the address names the day.
    expect(view([own("2027-03-22", "Graz", { url: address }), own("2027-03-20", "Wien", { url: address })]).ownDates?.get("M1")).toBe("2027-03-22");
  });
});
