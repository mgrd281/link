import type { Block, Page } from "@linkyo/blocks";
import { promisesTickets } from "@linkyo/blocks/feed-source";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FEED_STALE_DAYS } from "@/features/event-feeds/limits";
import { parseFeeds } from "@/features/event-feeds/rows";
import type * as SupabaseConfig from "@/lib/supabase/config";

import {
  cardPage,
  filterPublic,
  indexable,
  isOwnPicture,
  loadPublicPage,
  parseBlocks,
  parseLegal,
  parseTheme,
  searchTexts,
  signUpBlocks,
  toPublicPage,
  withoutThirdParties,
} from "./public-page";

const NOW = new Date("2026-11-22T12:00:00Z");
const link = (id: string, extra: Partial<Block> = {}): Block => ({ id, type: "link", title: id, url: `https://example.com/${id}`, visible: true, highlight: false, ...extra }) as Block;

const page = (blocks: Block[]): Page => ({
  profile: { username: "mila", displayName: "Mila", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: "de" },
  blocks,
});

describe("what visitors see", () => {
  it("drops hidden, out-of-schedule and newsletter blocks and keeps the order", () => {
    const blocks: Block[] = [
      link("first"),
      link("hidden", { visible: false }),
      link("later", { schedule: { from: "2026-12-01T00:00:00Z" } }),
      link("over", { schedule: { until: "2026-11-01T00:00:00Z" } }),
      link("running", { schedule: { from: "2026-11-01T00:00:00Z", until: "2026-12-01T00:00:00Z" } }),
      { id: "news", type: "newsletter", title: "Newsletter", visible: true, highlight: false },
      link("last"),
    ];
    expect(filterPublic(page(blocks), NOW).blocks.map((block) => block.id)).toEqual(["first", "running", "last"]);
  });

  it("leaves out a block that does not parse, one by one", () => {
    const raw = [
      { id: "ok", type: "link", title: "Fine", url: "https://example.com" },
      { id: "bad-url", type: "link", title: "Broken", url: "javascript:alert(1)" },
      { id: "unknown", type: "hologram" },
      "not even an object",
      { id: "text", type: "text", text: "Hello" },
    ];
    expect(parseBlocks(raw).map((block) => block.id)).toEqual(["ok", "text"]);
    expect(parseBlocks(null)).toEqual([]);
  });

  it("reads the answer of public_page() and filters it again", () => {
    const answer = {
      page: {
        profile: { username: "mila", displayName: "Mila", bio: "Hi", avatar: { src: "none:", alt: "" }, verified: false, locale: "ar" },
        blocks: [link("a"), link("b", { visible: false }), { id: "x", type: "nope" }],
      },
      theme: { template: "nocturne", accent: "not-a-color", buttonShape: "pill", mode: "dark", pairing: "unknown" },
      legal: { name: "Mila", address: 42 },
      updatedAt: "2026-11-22T10:00:00Z",
    };
    const found = toPublicPage(answer, NOW);
    expect(found?.page.profile.locale).toBe("ar");
    expect(found?.page.blocks.map((block) => block.id)).toEqual(["a"]);
    expect(found?.theme).toEqual({ template: "nocturne", buttonShape: "pill", mode: "dark" });
    expect(found?.legal).toEqual({ name: "Mila", address: "", email: "", phone: "" });
    expect(found?.updatedAt).toBe("2026-11-22T10:00:00Z");
  });

  it("hides the credit only when the server says so (hideCredit, ADR 0121: Pro and the owner's switch)", () => {
    const answer = { page: { profile: { username: "mila", displayName: "Mila", bio: "Hi", avatar: { src: "none:", alt: "" }, verified: false, locale: "de" }, blocks: [link("a")] } };
    expect(toPublicPage(answer, NOW)).not.toHaveProperty("credit");
    expect(toPublicPage({ ...answer, hideCredit: true }, NOW)?.credit).toBe(false);
    // Anything but true keeps it: a Free page whose stored switch is off gets no hideCredit at all.
    expect(toPublicPage({ ...answer, hideCredit: "true" }, NOW)).not.toHaveProperty("credit");
    expect(toPublicPage({ ...answer, page: { ...answer.page, profile: { ...answer.page.profile, visibility: { credit: false } } } }, NOW)).not.toHaveProperty("credit");
  });

  it("knows no page without a profile it can show", () => {
    expect(toPublicPage(null)).toBeNull();
    expect(toPublicPage({ page: { profile: { username: "x" }, blocks: [] } })).toBeNull();
    expect(toPublicPage({ page: "nope" })).toBeNull();
  });

  it("keeps only theme values the engine knows", () => {
    expect(parseTheme({ accent: "#00454c", tint: 0.4, background: "gradient" })).toEqual({ accent: "#00454c", tint: 0.4, background: "gradient" });
    expect(parseTheme({ tint: 7, background: "lava", preset: "nope" })).toEqual({});
    expect(parseTheme("nope")).toEqual({});
    expect(parseLegal(undefined)).toEqual({ name: "", address: "", email: "", phone: "" });
  });

  it("keeps the owner's work layout when the engine knows it", () => {
    for (const projects of ["auto", "bento", "list", "rail"] as const) expect(parseTheme({ template: "tiefdruck", projects })).toEqual({ template: "tiefdruck", projects });
    expect(parseTheme({ template: "werkbogen", projects: "masonry" })).toEqual({ template: "werkbogen" });
    expect(parseTheme({ projects: 3 })).toEqual({});
    expect(parseTheme({ projects: null, canvas: "wide", headings: "marker" })).toEqual({});
    expect(toPublicPage({ page: page([]), theme: { template: "werkbogen", projects: "rail", canvas: "column" } }, NOW)?.theme).toEqual({ template: "werkbogen", projects: "rail" });
  });

  it("keeps the canvas desktop layout of a handed-over page (ADR 0093)", () => {
    expect(parseTheme({ template: "atelier", desktop: "canvas" })).toEqual({ template: "atelier", desktop: "canvas" });
    expect(parseTheme({ desktop: "column" })).toEqual({ desktop: "column" });
    expect(parseTheme({ desktop: "spread" })).toEqual({});
    expect(toPublicPage({ page: page([]), theme: { template: "atelier", desktop: "canvas" } }, NOW)?.theme).toEqual({ template: "atelier", desktop: "canvas" });
  });

  it("keeps a handed-over page's second colour when it is a hex colour (ADR 0094)", () => {
    expect(parseTheme({ template: "atelier", spot: "#D9F523" })).toEqual({ template: "atelier", spot: "#D9F523" });
    expect(parseTheme({ spot: "lime" })).toEqual({});
    expect(parseTheme({ spot: "#D9F5" })).toEqual({});
    expect(parseTheme({ spot: 42 })).toEqual({});
  });

  it("never shows a confidential client's name", () => {
    const project = (extra: Partial<Extract<Block, { type: "project" }>>): Block => ({ id: "p", type: "project", slug: "kraftwerk", title: "Kraftwerk", summary: "A control room.", visible: true, highlight: false, ...extra });
    // A block that carries both cannot be saved through the schema; if one reaches the filter, the name goes.
    const [confidential, open, flagOnly] = filterPublic(page([project({ confidential: true, client: "Stadtwerke Beispiel" }), project({ id: "o", slug: "open", client: "Bäckerei Beispiel" }), project({ id: "f", slug: "flag", confidential: true })]), NOW).blocks;
    expect(confidential).toEqual(project({ confidential: true }));
    expect(confidential && "client" in confidential).toBe(false);
    expect(open?.type === "project" && open.client).toBe("Bäckerei Beispiel");
    expect(flagOnly).toEqual(project({ id: "f", slug: "flag", confidential: true }));
    // Read from the database, such a block does not parse at all: it fails closed.
    const answer = { page: { ...page([]), blocks: [project({ confidential: true, client: "Stadtwerke Beispiel" }), project({ id: "o", slug: "open", client: "Bäckerei Beispiel" })] } };
    const found = toPublicPage(answer, NOW);
    expect(found?.page.blocks.map((block) => block.id)).toEqual(["o"]);
    expect(JSON.stringify(found)).not.toContain("Stadtwerke");
  });

  it("finds nothing in a demo build (no database to ask)", async () => {
    await expect(loadPublicPage("mila")).resolves.toBeNull();
  });
});

// Past events leave the page by themselves (ADR 0097). filterPublic's steps, one case each (PLAN §3.2): newsletters
// first, then blocksShownNow, then the confidential client (above). At NOW (2026-11-22T12:00Z) the show of 2026-11-20
// has ended (at 2026-11-21T12:00Z); today's, 2026-11-22, has not (until 2026-11-23T12:00Z).
describe("sign-up blocks (the fan list, ADR 0122)", () => {
  const news = { id: "news", type: "newsletter", title: "Newsletter", visible: true, highlight: false } as Block;
  const complete = { name: "Mila Hart", address: "Musterstraße 1, 10115 Berlin", email: "mila@example.com", phone: "" };
  const answer = (legal: unknown, extra: Partial<Block> = {}) => ({
    page: { profile: { username: "mila", displayName: "Mila", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: "de" }, blocks: [link("a"), { ...news, ...extra }] },
    theme: {},
    legal,
    updatedAt: "2026-11-22T10:00:00Z",
  });

  it("stay only while the fan list takes sign-ups", () => {
    expect(filterPublic(page([link("a"), news]), NOW, { fans: true }).blocks.map((block) => block.id)).toEqual(["a", "news"]);
    expect(filterPublic(page([link("a"), news]), NOW, { fans: false }).blocks.map((block) => block.id)).toEqual(["a"]);
    expect(filterPublic(page([link("a"), news]), NOW).blocks.map((block) => block.id)).toEqual(["a"]);
  });

  it("stay only on a page whose legal notice names who receives the addresses", () => {
    expect(signUpBlocks(toPublicPage(answer(complete), NOW, [], { fans: true })?.page ?? page([])).map((block) => block.id)).toEqual(["news"]);
    for (const legal of [{}, { ...complete, address: "" }, { ...complete, email: "not-an-address" }, null]) {
      expect(signUpBlocks(toPublicPage(answer(legal), NOW, [], { fans: true })?.page ?? page([])), JSON.stringify(legal)).toEqual([]);
    }
    expect(signUpBlocks(toPublicPage(answer(complete), NOW)?.page ?? page([]))).toEqual([]);
  });

  it("follow the block's own switch and schedule like any block", () => {
    expect(signUpBlocks(toPublicPage(answer(complete, { visible: false }), NOW, [], { fans: true })?.page ?? page([]))).toEqual([]);
    expect(signUpBlocks(toPublicPage(answer(complete, { schedule: { from: "2026-12-01T00:00:00Z" } }), NOW, [], { fans: true })?.page ?? page([]))).toEqual([]);
  });

  it("never show on a paused page", () => {
    const paused = answer(complete);
    const profile = { ...paused.page.profile, visibility: { paused: true } };
    expect(signUpBlocks(toPublicPage({ ...paused, page: { ...paused.page, profile } }, NOW, [], { fans: true })?.page ?? page([]))).toEqual([]);
  });
});

describe("shows that have ended", () => {
  type Show = Extract<Block, { type: "events" }>["items"][number];
  const show = (date: string, city: string): Show => ({ date, city, venue: "Halle", url: `https://tickets.example.com/${city}`, status: "onsale" });
  const events = (id: string, items: Show[], title?: string): Block => ({ id, type: "events", ...(title ? { title } : {}), items, visible: true, highlight: false });
  const header = (id: string, action?: { label: string; url: string }): Block => ({ id, type: "header", title: id, ...(action ? { action } : {}), visible: true, highlight: false });
  const newsletter: Block = { id: "news", type: "newsletter", title: "Newsletter", visible: true, highlight: false };
  const ids = (blocks: Block[]) => blocks.map((block) => block.id);
  const ENDED = show("2026-11-20", "Leipzig");
  const TODAY = show("2026-11-22", "Wien");

  it("leave an events block, and an events block with none upcoming is gone", () => {
    const { blocks } = filterPublic(page([events("tour", [ENDED, TODAY, show("2026-12-01", "Graz")], "Shows"), events("past", [ENDED], "Earlier"), link("site")]), NOW);
    expect(ids(blocks)).toEqual(["tour", "site"]);
    const [tour] = blocks;
    expect(tour?.type === "events" && tour.items.map((item) => item.city)).toEqual(["Wien", "Graz"]);
  });

  it("take the section title with them when the section held nothing else, and nothing more", () => {
    const blocks = [header("tour"), events("dates", [ENDED]), header("more"), events("next", [ENDED]), link("site")];
    expect(ids(filterPublic(page(blocks), NOW).blocks)).toEqual(["more", "site"]);
  });

  it("leave a section title with an action of its own: its title and its button stay", () => {
    const action = { label: "All dates", url: "https://tickets.example.com/mila" };
    expect(ids(filterPublic(page([header("tour", action), events("dates", [ENDED])]), NOW).blocks)).toEqual(["tour"]);
    // An action without words is no action: nothing would be drawn under the title.
    expect(ids(filterPublic(page([header("tour", { label: " ", url: action.url }), events("dates", [ENDED])]), NOW).blocks)).toEqual([]);
  });

  it("are judged after the newsletter sign-ups went: a title over only those and ended shows goes too", () => {
    expect(ids(filterPublic(page([header("tour"), newsletter, events("dates", [ENDED])]), NOW).blocks)).toEqual([]);
    // Anything else visitors still get keeps the title.
    expect(ids(filterPublic(page([header("tour"), newsletter, events("dates", [ENDED]), link("site")]), NOW).blocks)).toEqual(["tour", "site"]);
  });

  it("are trimmed when the answer of public_page() is read, which SQL never does", () => {
    const answer = { page: { ...page([]), blocks: [header("tour"), events("dates", [ENDED]), events("next", [ENDED, TODAY], "Shows"), link("site")] } };
    const found = toPublicPage(answer, NOW);
    expect(found?.page.blocks.map((block) => block.id)).toEqual(["next", "site"]);
    expect(JSON.stringify(found)).not.toContain("Leipzig");
    // Once today's show has ended too, the block goes; the link stays.
    expect(toPublicPage(answer, new Date("2026-11-23T12:00:00Z"))?.page.blocks.map((block) => block.id)).toEqual(["site"]);
  });
});

describe("nothing from another origin (GDPR)", () => {
  const HOSTED = "https://abcd1234.supabase.co";
  const OWN = `${HOSTED}/storage/v1/object/public/media/uid/2026/a.webp`;
  const FOREIGN = "https://tracker.example/p.gif";
  afterEach(() => vi.unstubAllEnvs());

  it("knows which pictures a visitor's browser may load", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", HOSTED);
    for (const src of ["none:", "sample:mila-avatar", "data:image/webp;base64,AAAA", OWN, "https://i.ytimg.com/vi/x/hqdefault.jpg"]) expect(isOwnPicture(src), src).toBe(true);
    for (const src of [FOREIGN, "http://tracker.example/p.gif", "//tracker.example/p.gif", "HTTPS://tracker.example/p.gif", "/\\tracker.example/p.gif", "ftp://tracker.example/p.gif", "data:text/html,x", `${HOSTED}.evil.example/storage/v1/object/public/media/a.jpg`, "http://i.ytimg.com/vi/x/hqdefault.jpg", "https://i.ytimg.com/a.svg", "https://i.ytimg.com/a.svg?x", `${HOSTED}/storage/v1/object/public/media/u/a.svg`]) {
      expect(isOwnPicture(src), src).toBe(false);
    }
  });

  it("replaces every foreign picture, wherever it sits in the page, and keeps our own", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", HOSTED);
    const raw = {
      page: {
        profile: {
          username: "mila",
          displayName: "Mila",
          bio: "",
          avatar: { src: FOREIGN, alt: "Mila", focal: [0.5, 0.2] },
          hero: { src: OWN, alt: "" },
          logo: { src: "http://tracker.example/logo.png", alt: "" },
          verified: false,
          locale: "de",
        },
        blocks: [
          { id: "g", type: "gallery", images: [{ src: OWN, alt: "one" }, { src: FOREIGN, alt: "two" }, { src: "sample:gallery-1", alt: "three" }] },
          { id: "b", type: "brands", items: [{ name: "Werk 9", logo: { src: "//tracker.example/l.png", alt: "" } }] },
          { id: "v", type: "video", title: "Clip", provider: "youtube", url: "https://youtube.com/watch?v=x", poster: { src: "https://i.ytimg.com/vi/x/hqdefault.jpg", alt: "" } },
        ],
      },
    };
    const found = toPublicPage(raw, NOW);
    expect(found?.page.profile.avatar).toEqual({ src: "none:", alt: "Mila", focal: [0.5, 0.2] });
    expect(found?.page.profile.hero?.src).toBe(OWN);
    expect(found?.page.profile.logo?.src).toBe("none:");
    const [gallery, brands, video] = found?.page.blocks ?? [];
    expect(gallery?.type === "gallery" ? gallery.images.map((image) => image.src) : null).toEqual([OWN, "none:", "sample:gallery-1"]);
    expect(brands?.type === "brands" ? brands.items[0]?.logo?.src : null).toBe("none:");
    expect(video?.type === "video" ? video.poster.src : null).toBe("https://i.ytimg.com/vi/x/hqdefault.jpg");
    // Nothing a browser would fetch from another host is left anywhere in the page.
    expect(JSON.stringify(found?.page)).not.toContain("tracker.example");
  });

  it("drops a hero clip that is not one of ours (it would start by itself on a visitor's phone)", () => {
    const profile = { username: "mila", displayName: "Mila", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: "de" as const };
    const withMotion = (src: string): Page => ({ profile: { ...profile, motion: { src } }, blocks: [] });
    for (const src of ["https://cdn.example.com/loop.mp4", "http://cdn.example.com/loop.mp4", "sample:motion-../../x", "/media/motion/lina.mp4"]) {
      expect(withoutThirdParties(withMotion(src)).profile.motion, src).toBeUndefined();
    }
    expect(withoutThirdParties(withMotion("sample:motion-lina")).profile.motion).toEqual({ src: "sample:motion-lina" });
    expect(toPublicPage({ page: withMotion("https://cdn.example.com/loop.mp4") }, NOW)?.page.profile).not.toHaveProperty("motion");
  });
});

/** ADR 0095: the media kit reaches visitors only while its owner has it on. */
describe("the media kit", () => {
  const kit = { reach: [{ id: "ig", platform: "instagram", handle: "@mila", metric: "followers", value: 83_117 }], offers: [{ id: "o", title: "Video", from: 1200 }], email: "kit@example.com", work: [{ block: "card" }] };
  const answer = (mediaKit: Record<string, unknown>, visibility?: Record<string, unknown>) => ({
    page: {
      profile: { username: "mila", displayName: "Mila", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: "de", mediaKit, ...(visibility ? { visibility } : {}) },
      blocks: [{ id: "card", type: "card", title: "Work", url: "https://example.com/work", image: { src: "https://tracker.example/p.jpg", alt: "" }, visible: true, highlight: false }],
    },
  });

  it("is kept while it is on", () => {
    expect(toPublicPage(answer({ ...kit, on: true }), NOW)?.page.profile.mediaKit).toEqual({ ...kit, on: true });
  });

  it("is dropped when it is off, with every figure, rate and address in it", () => {
    for (const off of [{ ...kit }, { ...kit, on: false }, { ...kit, on: "yes" }]) {
      const found = toPublicPage(answer(off), NOW);
      expect(found?.page.profile).not.toHaveProperty("mediaKit");
      expect(JSON.stringify(found)).not.toMatch(/83117|1200|kit@example\.com/);
    }
  });

  it("is dropped on a paused page, even when it is on", () => {
    const found = toPublicPage(answer({ ...kit, on: true }, { paused: true }), NOW);
    expect(found?.page.profile).not.toHaveProperty("mediaKit");
  });

  it("changes nothing about foreign pictures: the work it names still loses them", () => {
    const found = toPublicPage(answer({ ...kit, on: true }), NOW);
    const card = found?.page.blocks.find((block) => block.id === "card");
    expect(card?.type === "card" ? card.image.src : null).toBe("none:");
    expect(JSON.stringify(found?.page)).not.toContain("tracker.example");
  });
});

/** D-09: Settings › Sichtbarkeit, as the public page reads it. */
describe("a paused page", () => {
  const answer = (visibility: Record<string, unknown> | undefined) => ({
    page: {
      profile: {
        username: "mila",
        displayName: "Mila Berg",
        bio: "Songs and shows.",
        tagline: "Singer · Köln",
        location: "Köln",
        stats: [{ value: "2M", label: "followers" }],
        avatar: { src: "sample:avatar-1", alt: "Mila" },
        hero: { src: "sample:hero-1", alt: "" },
        verified: false,
        locale: "ar",
        ...(visibility ? { visibility } : {}),
      },
      blocks: [link("a"), link("b")],
    },
    theme: { template: "nocturne" },
    legal: { name: "Mila Berg", address: "Straße 1", email: "mila@example.com", phone: "" },
    updatedAt: "2026-11-22T10:00:00Z",
  });

  it("keeps only the name, the photo and the language: no block, no line, no numbers, no hero", () => {
    const found = toPublicPage(answer({ paused: true }), NOW);
    expect(found?.paused).toBe(true);
    expect(found?.page.blocks).toEqual([]);
    expect(found?.page.profile).toEqual({ username: "mila", displayName: "Mila Berg", bio: "", avatar: { src: "sample:avatar-1", alt: "Mila" }, verified: false, locale: "ar", visibility: { paused: true } });
  });

  it("is a normal page again once the pause is off (or was never set)", () => {
    for (const visibility of [{ paused: false }, undefined, { paused: "garbage" }]) {
      const found = toPublicPage(answer(visibility), NOW);
      expect(found?.paused, JSON.stringify(visibility)).toBe(false);
      expect(found?.page.blocks.map((block) => block.id)).toEqual(["a", "b"]);
      expect(found?.page.profile.tagline).toBe("Singer · Köln");
    }
  });

  it("is never indexed, whatever the search switch says", () => {
    expect(indexable(toPublicPage(answer({ paused: true, search: true }), NOW)!)).toBe(false);
  });
});

describe("search engines and link cards", () => {
  const profile = (visibility?: Page["profile"]["visibility"], extra: Partial<Page["profile"]> = {}): Page["profile"] => ({
    username: "mila",
    displayName: "Mila Berg",
    bio: "Songs and shows.",
    avatar: { src: "none:", alt: "" },
    verified: false,
    locale: "de",
    ...extra,
    ...(visibility ? { visibility } : {}),
  });

  it("may index the page unless the owner switched search engines off", () => {
    expect(indexable({ page: { profile: profile(), blocks: [] }, paused: false })).toBe(true);
    expect(indexable({ page: { profile: profile({ search: true }), blocks: [] }, paused: false })).toBe(true);
    expect(indexable({ page: { profile: profile({ search: false }), blocks: [] }, paused: false })).toBe(false);
  });

  it("uses the owner's title and description, else the name and the tagline or bio", () => {
    expect(searchTexts(profile())).toEqual({ title: "Mila Berg", description: "Songs and shows." });
    expect(searchTexts(profile(undefined, { tagline: "Singer · Köln" }))).toEqual({ title: "Mila Berg", description: "Singer · Köln" });
    expect(searchTexts(profile({ title: "Mila Berg – Sängerin aus Köln", description: "Konzerte, Songs und Tickets." }))).toEqual({
      title: "Mila Berg – Sängerin aus Köln",
      description: "Konzerte, Songs und Tickets.",
    });
    // Empty or blank means today's default.
    expect(searchTexts(profile({ title: "  ", description: "" }))).toEqual({ title: "Mila Berg", description: "Songs and shows." });
  });

  it("cuts a long line to 160 characters, never in the middle of a character", () => {
    const { description } = searchTexts(profile(undefined, { bio: `${"a".repeat(158)}😀😀😀` }));
    expect(Array.from(description)).toHaveLength(160);
    expect(description.endsWith("😀…")).toBe(true);
  });

  it("names a paused page by its title only", () => {
    expect(searchTexts(profile({ paused: true, description: "Konzerte" }), true)).toEqual({ title: "Mila Berg", description: "" });
  });

  it("puts the search title and description on the link card in place of the name and line", () => {
    const own = { page: { profile: profile({ title: "Mila – Live", description: "Tickets und Songs" }, { tagline: "Singer" }), blocks: [] }, paused: false };
    expect(cardPage(own).profile).toMatchObject({ displayName: "Mila – Live", tagline: "Tickets und Songs" });
    const plain = { page: { profile: profile(), blocks: [] }, paused: false };
    expect(cardPage(plain)).toBe(plain.page);
    const paused = { page: { profile: profile({ paused: true, title: "Mila – Live", description: "Tickets" }), blocks: [] }, paused: true };
    expect(cardPage(paused).profile).toMatchObject({ displayName: "Mila – Live" });
    expect(cardPage(paused).profile.tagline).toBeUndefined();
  });
});

/**
 * Tour dates from ticket providers (ADR 0104): `public_event_feeds()` is read beside `public_page()`, and the connected
 * artists' upcoming shows join their events blocks on the server, in date order among the creator's own. At NOW
 * (2026-11-22T12:00Z) the show of 2026-11-20 has ended; the others are ahead.
 */
describe("tour dates from a connected artist", () => {
  type Show = Extract<Block, { type: "events" }>["items"][number];
  type Shown = Extract<Block, { type: "events" }>;
  const FEED = { provider: "ticketmaster", id: "K8vZ9171Mila", name: "Mila" } as const;
  const own = (date: string, city: string, extra: Partial<Show> = {}): Show => ({ date, city, venue: "Halle", url: `https://tickets.example.com/own/${city}`, status: "onsale", ...extra });
  const synced = (id: string, date: string, city: string) => ({ id, date, city, venue: "Arena", url: `https://www.ticketmaster.de/event/${id}`, status: "onsale" as const });
  /** An events block naming the artist, or (`feed` null) one without a connection. */
  const tour = (id: string, items: Show[], feed: Record<string, unknown> | null = FEED) => ({ id, type: "events", title: "Shows", items, ...(feed ? { feed } : {}), visible: true, highlight: false });
  /** The answer of public_event_feeds(), as SQL builds it (snake case nowhere: provider, id, items, total, syncedAt). */
  const feedsAnswer = (id: string = FEED.id) => [
    { provider: "ticketmaster", id, items: [synced("e0", "2026-11-20", "Leipzig"), synced("e1", "2026-11-30", "Wien"), synced("e2", "2026-12-05", "Linz")], total: 3, syncedAt: "2026-11-22T06:00:00+00:00" },
  ];
  const answer = (blocks: unknown[], visibility?: Record<string, unknown>) => ({
    page: { profile: { username: "mila", displayName: "Mila", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: "de", ...(visibility ? { visibility } : {}) }, blocks },
    updatedAt: "2026-11-22T10:00:00Z",
  });
  const eventsOf = (found: ReturnType<typeof toPublicPage>, id = "tour"): Shown | undefined => found?.page.blocks.find((block): block is Shown => block.id === id && block.type === "events");
  const cities = (block: Shown | undefined) => block?.items.map((item) => item.city);

  it("merges the feed's upcoming shows with the own ones, in date order, each synced one marked by its source", () => {
    const found = toPublicPage(answer([tour("tour", [own("2026-12-01", "Graz")])]), NOW, parseFeeds(feedsAnswer()));
    const block = eventsOf(found);
    expect(cities(block)).toEqual(["Wien", "Graz", "Linz"]);
    expect(block?.items.map((item) => item.source)).toEqual([{ provider: "ticketmaster", id: "e1" }, undefined, { provider: "ticketmaster", id: "e2" }]);
    // The ended show never reaches a visitor.
    expect(JSON.stringify(found)).not.toContain("Leipzig");
    // A second block naming the same artist (a duplicated block) shows only its own dates.
    const twice = toPublicPage(answer([tour("tour", []), tour("copy", [own("2026-12-02", "Bern")])]), NOW, parseFeeds(feedsAnswer()));
    expect(cities(eventsOf(twice))).toEqual(["Wien", "Linz"]);
    expect(cities(eventsOf(twice, "copy"))).toEqual(["Bern"]);
  });

  it("hands the Poster an offsale show's mark through the whole visitor path, and only the merge sets it", () => {
    // public_event_feeds() as stored: one show the provider lists as not on sale, one as rescheduled, one plain.
    const feeds = parseFeeds([
      {
        ...feedsAnswer()[0],
        items: [{ ...synced("e1", "2026-11-30", "Wien"), providerStatus: "offsale" }, { ...synced("e2", "2026-12-05", "Linz"), providerStatus: "rescheduled" }, synced("e3", "2026-12-07", "Graz")],
      },
    ]);
    const found = toPublicPage(answer([tour("tour", [own("2026-12-01", "Bern")])]), NOW, feeds);
    const items = eventsOf(found)?.items ?? [];
    expect(items.map((item) => item.city)).toEqual(["Wien", "Bern", "Linz", "Graz"]);
    // parseFeeds → withFeeds → filterPublic → withoutThirdParties keep the mark on the offsale show alone.
    expect(items.map((item) => item.source)).toStrictEqual([
      { provider: "ticketmaster", id: "e1", offsale: true },
      undefined,
      { provider: "ticketmaster", id: "e2" },
      { provider: "ticketmaster", id: "e3" },
    ]);
    expect(items.map((item) => promisesTickets(item))).toEqual([false, true, true, true]);
    // Every synced row stays on sale with its link; the provider's word itself never reaches the page.
    expect(items.every((item) => item.status === "onsale")).toBe(true);
    expect(items[0]?.url).toBe("https://www.ticketmaster.de/event/e1");
    expect(JSON.stringify(found)).not.toMatch(/providerStatus|rescheduled|:"offsale"/);
  });

  it("drops a stored offsale mark with the rest of a stored `source`", () => {
    // As a stored page could carry it (a type only: the schema has no such key).
    const forged = own("2026-12-03", "Salzburg", { source: { provider: "ticketmaster", id: "forged", offsale: true } as Show["source"] });
    for (const block of [tour("tour", [forged], null), tour("tour", [forged])]) {
      const found = toPublicPage(answer([block]), NOW, parseFeeds(feedsAnswer()));
      const shown = eventsOf(found)?.items.find((item) => item.city === "Salzburg");
      expect(shown).toStrictEqual(own("2026-12-03", "Salzburg"));
      expect(shown && promisesTickets(shown)).toBe(true);
      expect(JSON.stringify(found)).not.toMatch(/forged|offsale/);
    }
  });

  it("drops a stored `source`: only the merge marks a show as synced", () => {
    const forged = own("2026-12-03", "Salzburg", { source: { provider: "ticketmaster", id: "forged" } });
    // On a block without a feed, and on one whose feed is read: the stored show stays, as an own date.
    for (const block of [tour("tour", [forged], null), tour("tour", [forged])]) {
      const found = toPublicPage(answer([block]), NOW, parseFeeds(feedsAnswer()));
      const shown = eventsOf(found);
      expect(shown?.items.find((item) => item.city === "Salzburg")).toEqual(own("2026-12-03", "Salzburg"));
      expect(JSON.stringify(found)).not.toContain("forged");
    }
    // Without any feed, nothing on the page carries a source.
    expect(JSON.stringify(toPublicPage(answer([tour("tour", [forged])]), NOW))).not.toContain('"source"');
  });

  it("shows the own dates of a block whose feed is not in the list, and leaves out a block that had only the feed", () => {
    const other = parseFeeds(feedsAnswer("K8vZ9171Other"));
    const found = toPublicPage(answer([tour("tour", [own("2026-12-01", "Graz")]), tour("only", [])]), NOW, other);
    expect(cities(eventsOf(found))).toEqual(["Graz"]);
    expect(eventsOf(found, "only")).toBeUndefined();
    expect(JSON.stringify(found)).not.toMatch(/Wien|Linz|"source"/);
    // The same with no feed at all (the default).
    expect(cities(eventsOf(toPublicPage(answer([tour("tour", [own("2026-12-01", "Graz")])]), NOW)))).toEqual(["Graz"]);
  });

  it("leaves out a synced show whose day has ended at its venue, and keeps an own show on that day by the 36 hours", () => {
    // NOW is 12:00 UTC on 22 November: that day ended in Kiritimati (UTC+14) at 10:00 UTC, in New York it runs until
    // 05:00 UTC on the 23rd. The creator's own show in Kiritimati that day has no zone and stays until 12:00 UTC.
    const feeds = parseFeeds([
      {
        provider: "ticketmaster",
        id: FEED.id,
        items: [
          { ...synced("k1", "2026-11-22", "Kiritimati"), timezone: "Pacific/Kiritimati", country: "KI" },
          { ...synced("n1", "2026-11-22", "New York"), timezone: "America/New_York", country: "US" },
        ],
        total: 2,
        syncedAt: "2026-11-22T06:00:00+00:00",
      },
    ]);
    expect(feeds[0]?.items.map((show) => show.timezone)).toEqual(["Pacific/Kiritimati", "America/New_York"]);
    const syncedOnly = toPublicPage(answer([tour("tour", [])]), NOW, feeds);
    expect(cities(eventsOf(syncedOnly))).toEqual(["New York"]);
    expect(JSON.stringify(syncedOnly)).not.toMatch(/Kiritimati|"timezone"/);
    const withOwn = toPublicPage(answer([tour("tour", [own("2026-11-22", "Kiritimati")])]), NOW, feeds);
    expect(eventsOf(withOwn)?.items.map((item) => [item.city, item.source?.id ?? null])).toEqual([
      ["Kiritimati", null],
      ["New York", "n1"],
    ]);
  });

  it("never merges a paused page: name and photo only, no synced show", () => {
    const found = toPublicPage(answer([tour("tour", [own("2026-12-01", "Graz")])], { paused: true }), NOW, parseFeeds(feedsAnswer()));
    expect(found?.paused).toBe(true);
    expect(found?.page.blocks).toEqual([]);
    expect(JSON.stringify(found)).not.toMatch(/Wien|Linz|Graz|ticketmaster/);
  });

  describe("read beside public_page()", () => {
    /** The two RPCs as the anon client answers them; `feeds` is what public_event_feeds() gives, or a rejection. */
    async function load(
      feeds: { data: unknown; error: unknown } | Error,
      page: { data: unknown; error: unknown } = { data: answer([tour("tour", [own("2026-12-01", "Graz")])]), error: null },
      domain: { data: unknown; error: unknown } | Error = { data: null, error: null },
      domainsOn = true,
    ) {
      const rpc = vi.fn((name: string) => {
        if (name === "public_page") return Promise.resolve(page);
        // The page's own domain (ADR 0125), read beside them.
        if (name === "public_domain") return domain instanceof Error ? Promise.reject(domain) : Promise.resolve(domain);
        return feeds instanceof Error ? Promise.reject(feeds) : Promise.resolve(feeds);
      });
      vi.resetModules();
      vi.doMock("@/lib/supabase/config", async (importOriginal) => ({ ...(await importOriginal<typeof SupabaseConfig>()), supabaseEnabled: true }));
      vi.doMock("@/lib/supabase/server", () => ({ anonServerSupabase: () => ({ rpc }) }));
      // Custom domains' switch (ADR 0125): the Vercel token and project, read by the server and the proxy alike.
      vi.doMock("@/features/custom-domains/server/config", () => ({ domainsEnabled: () => domainsOn }));
      const { loadPublicPage: loadFresh } = await import("./public-page");
      return { found: loadFresh("mila"), rpc };
    }
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(NOW);
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.doUnmock("@/lib/supabase/config");
      vi.doUnmock("@/lib/supabase/server");
      vi.doUnmock("@/features/custom-domains/server/config");
      vi.resetModules();
    });

    it("asks for the feeds with the stale window (FEED_STALE_DAYS) and merges them", async () => {
      const { found, rpc } = await load({ data: feedsAnswer(), error: null });
      expect(cities(eventsOf(await found))).toEqual(["Wien", "Graz", "Linz"]);
      expect(rpc).toHaveBeenCalledTimes(3);
      expect(rpc).toHaveBeenCalledWith("public_page", { handle: "mila" });
      expect(rpc).toHaveBeenCalledWith("public_domain", { handle: "mila" });
      expect(rpc).toHaveBeenCalledWith("public_event_feeds", { handle: "mila", stale_days: FEED_STALE_DAYS });
      expect(FEED_STALE_DAYS).toBe(14);
    });

    it.each([
      ["the hosted database without the migration (PGRST202)", { data: null, error: { code: "PGRST202", message: "Could not find the function public.public_event_feeds(handle, stale_days) in the schema cache" } }],
      ["any other error", { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } }],
      ["an answer that is no list", { data: { nope: true }, error: null }],
      ["a rejected request", new Error("fetch failed")],
    ] as const)("still shows the page, with its own dates, on %s", async (_case, feeds) => {
      const { found } = await load(feeds);
      const page = await found;
      expect(page?.page.profile.username).toBe("mila");
      expect(cities(eventsOf(page))).toEqual(["Graz"]);
      expect(JSON.stringify(page)).not.toContain('"source"');
    });

    it("names the page's own domain while it is its address (ADR 0125), and none on any error", async () => {
      expect((await (await load({ data: [], error: null }, undefined, { data: "www.mila-musik.de", error: null })).found)?.domain).toBe("www.mila-musik.de");
      expect((await (await load({ data: [], error: null })).found)?.domain).toBeNull();
      for (const domain of [{ data: null, error: { code: "PGRST202", message: "Could not find the function" } }, { data: "<b>evil</b>", error: null }, new Error("fetch failed")]) {
        const page = await (await load({ data: [], error: null }, undefined, domain)).found;
        expect(page?.page.profile.username).toBe("mila");
        expect(page?.domain).toBeNull();
      }
    });

    it("names no domain and does not ask while custom domains are switched off (ADR 0125), even for an active one", async () => {
      const { found, rpc } = await load({ data: [], error: null }, undefined, { data: "www.mila-musik.de", error: null }, false);
      expect((await found)?.domain).toBeNull();
      expect(rpc).not.toHaveBeenCalledWith("public_domain", expect.anything());
      expect(rpc).toHaveBeenCalledTimes(2);
    });

    it("fails as before when public_page() itself fails, whatever the feeds say", async () => {
      const { found } = await load({ data: feedsAnswer(), error: null }, { data: null, error: { code: "57014", message: "timeout" } });
      await expect(found).rejects.toThrow("public_page failed: timeout");
    });
  });
});

describe("the page's other languages (ADR 0124)", () => {
  const answer = (translations: unknown, paused = false) => ({
    page: {
      profile: {
        username: "mila",
        displayName: "Mila",
        bio: "Lieder und Konzerte",
        avatar: { src: "none:", alt: "" },
        verified: false,
        locale: "de",
        translations,
        ...(paused ? { visibility: { paused: true } } : {}),
      },
      blocks: [link("Tickets"), link("Geheim", { visible: false })],
    },
    theme: {},
    legal: {},
    updatedAt: "2026-11-22T10:00:00Z",
  });

  it("keep only translations of texts visitors get: a hidden block's, an old text's and a broken entry go", async () => {
    const { textKey } = await import("@linkyo/blocks/translations");
    const found = toPublicPage(
      answer({
        en: {
          profile: { [textKey("Lieder und Konzerte")]: "Songs and shows", [textKey("Alter Text")]: "Old text" },
          blocks: { Tickets: { [textKey("Tickets")]: "Tickets!" }, Geheim: { [textKey("Geheim")]: "Secret" } },
        },
        fr: { profile: { x: "Bonjour" } },
        ar: "broken",
      }),
      NOW,
    );
    expect(found?.page.profile.translations).toEqual({
      en: { profile: { [textKey("Lieder und Konzerte")]: "Songs and shows" }, blocks: { Tickets: { [textKey("Tickets")]: "Tickets!" } } },
    });
  });

  it("are gone on a paused page and on a page without any", () => {
    expect(toPublicPage(answer({ en: { profile: { abc: "Songs" } } }, true), NOW)?.page.profile.translations).toBeUndefined();
    expect(toPublicPage(answer(undefined), NOW)?.page.profile).not.toHaveProperty("translations");
    expect(toPublicPage(answer({ en: { profile: { abc: "Not a text of the page" } } }), NOW)?.page.profile).not.toHaveProperty("translations");
  });
});
