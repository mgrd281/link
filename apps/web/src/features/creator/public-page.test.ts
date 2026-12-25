import type { Block, BlockOf, Page } from "@linkyo/blocks";
import { bookingView } from "@linkyo/blocks/booking";
import { promisesTickets } from "@linkyo/blocks/feed-source";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FEED_STALE_DAYS } from "@/features/event-feeds/limits";
import { PREVIEWS } from "@/features/previews/registry";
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
    // "Dark in dark mode" is a stored mode like the others (D4 item 8); an unknown one leaves the design its own.
    expect(parseTheme({ template: "daylight", mode: "auto" })).toEqual({ template: "daylight", mode: "auto" });
    expect(parseTheme({ template: "daylight", mode: "system" })).toEqual({ template: "daylight" });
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

  it("keeps the list look of a handed-over page's links, like the canvas, through a claim", () => {
    expect(parseTheme({ template: "atelier", desktop: "canvas", links: "list" })).toEqual({ template: "atelier", desktop: "canvas", links: "list" });
    expect(parseTheme({ links: "tiles" })).toEqual({ links: "tiles" });
    expect(parseTheme({ links: "menu" })).toEqual({});
    expect(parseTheme({ links: 2 })).toEqual({});
    // Chili Massage's prepared page, as his claim stores it (features/previews/claim.ts) and his public page reads it.
    const claimed = PREVIEWS.chilimassage?.theme;
    expect(claimed?.links).toBe("list");
    expect(toPublicPage({ page: page([]), theme: claimed }, NOW)?.theme).toEqual(claimed);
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
    for (const src of [FOREIGN, "http://tracker.example/p.gif", "//tracker.example/p.gif", "HTTPS://tracker.example/p.gif", "/\\tracker.example/p.gif", "ftp://tracker.example/p.gif", "data:text/html,x", `${HOSTED}.evil.example/storage/v1/object/public/media/a.jpg`, "http://i.ytimg.com/vi/x/hqdefault.jpg", "https://i.ytimg.com/a.svg", "https://i.ytimg.com/a.svg?x", "https://i.ytimg.com/vi/x/hq.jpg#x.svg", `${HOSTED}/storage/v1/object/public/media/u/a.svg`]) {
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

  // ADR 0024 and 0094: an image block's moving picture and a short's own clip follow the hero clip's rule.
  describe("the clips blocks play", () => {
    const profile = { username: "mila", displayName: "Mila", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: "de" as const };
    const FOREIGN_CLIPS = ["https://cdn.example.com/loop.mp4", "http://cdn.example.com/loop.mp4", "sample:motion-../../x", "sample:motion-Lina", "/media/motion/lina.mp4", "//cdn.example.com/loop.mp4"];
    const film = (src: string, id = "film"): Block => ({ id, type: "image", visible: true, highlight: false, image: { src: "sample:ex-motion-lina", alt: "Video: Lina" }, url: "https://example.com/book", motion: { src } });
    const clips = (...srcs: string[]): Block => ({
      id: "clips",
      type: "shorts",
      visible: true,
      highlight: false,
      items: srcs.map((src, index) => ({ title: `Clip ${String(index + 1)}`, url: "https://example.com/book", poster: { src: "sample:ex-clip-buchan-rain", alt: "" }, motion: { src } })),
    });
    const pageOf = (...blocks: Block[]): Page => ({ profile, blocks });

    it("keep an image block's clip only when it is one of ours, and the picture with its link and words always", () => {
      const [kept] = withoutThirdParties(pageOf(film("sample:motion-lina"))).blocks;
      expect(kept).toEqual(film("sample:motion-lina"));
      for (const src of FOREIGN_CLIPS) {
        const [block] = withoutThirdParties(pageOf(film(src))).blocks;
        expect(block, src).not.toHaveProperty("motion");
        const { motion: _gone, ...still } = film(src) as BlockOf<"image">;
        expect(block, src).toEqual(still);
      }
    });

    it("keep each short's own clip only when it is one of ours, item by item", () => {
      const [block] = withoutThirdParties(pageOf(clips("sample:motion-buchan-rain", "https://cdn.example.com/loop.mp4", "sample:motion-../../x"))).blocks;
      const items = block?.type === "shorts" ? block.items : [];
      expect(items.map((item) => item.motion)).toEqual([{ src: "sample:motion-buchan-rain" }, undefined, undefined]);
      expect(items.map((item) => "motion" in item)).toEqual([true, false, false]);
      // The posters, words and links stay.
      expect(items.map((item) => [item.title, item.url, item.poster.src])).toEqual([1, 2, 3].map((n) => [`Clip ${String(n)}`, "https://example.com/book", "sample:ex-clip-buchan-rain"]));
    });

    it("are filtered when the answer of public_page() is read, so no foreign clip reaches a visitor", () => {
      const raw = { page: pageOf(film("https://cdn.example.com/loop.mp4", "foreign"), clips("https://cdn.example.com/short.mp4"), film("sample:motion-lina", "own")) };
      const [foreign, shorts, own] = toPublicPage(raw, NOW)?.page.blocks ?? [];
      expect(foreign).not.toHaveProperty("motion");
      expect(foreign?.type === "image" ? foreign.image.src : null).toBe("sample:ex-motion-lina");
      expect(shorts?.type === "shorts" ? shorts.items[0] : null).not.toHaveProperty("motion");
      expect(own?.type === "image" ? own.motion : null).toEqual({ src: "sample:motion-lina" });
      expect(JSON.stringify(toPublicPage(raw, NOW)?.page)).not.toContain("cdn.example.com");
    });

    it("change nothing for a block without a clip or of another type", () => {
      const blocks: Block[] = [
        { id: "still", type: "image", visible: true, highlight: false, image: { src: "sample:gallery-1", alt: "A still" } },
        { id: "link", type: "link", visible: true, highlight: false, title: "Book", url: "https://example.com/book" },
      ];
      expect(withoutThirdParties(pageOf(...blocks)).blocks).toEqual(blocks);
    });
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

    it("never asks for public_page_extras() while bookings are switched off: two calls, as before (ADR 0110 §4)", async () => {
      const { found, rpc } = await load({ data: feedsAnswer(), error: null }, undefined, undefined, false);
      expect((await found)?.booking).toBeUndefined();
      expect(rpc.mock.calls.map(([name]) => name).sort()).toEqual(["public_event_feeds", "public_page"]);
    });
  });

  /**
   * With bookings switched on (NEXT_PUBLIC_BOOKINGS=1), `public_page_extras()` takes the place of `public_event_feeds()`:
   * the feeds, the offer and the hours in one call, so a render still makes two. A database migrated to `event_feeds`
   * but not to the bookings (the hosted state before the owner's bookings step) answers PGRST202: the tour dates must
   * then show unchanged, from `public_event_feeds()`, and there is no offer (ADR 0110 §4, SA-8).
   */
  describe("with bookings switched on", () => {
    type Answer = { data: unknown; error: unknown } | Error;
    const OFFER = { displayName: "Mila", services: [{ id: "s1", title: "Beratung", options: [{ id: "o1", minutes: 60 }] }] };
    const HOURS = { timeZone: "Europe/Berlin", days: [{ weekday: 1, ranges: [[540, 1020]] }] };
    const missing = { data: null, error: { code: "PGRST202", message: "Could not find the function public.public_page_extras(handle, stale_days) in the schema cache" } };

    async function loader(answers: { extras: Answer; feeds?: Answer }) {
      const rpc = vi.fn((name: string) => {
        const reply: Answer =
          name === "public_page" ? { data: answer([tour("tour", [own("2026-12-01", "Graz")])]), error: null } : name === "public_page_extras" ? answers.extras : (answers.feeds ?? new Error(`unexpected ${name}`));
        return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply);
      });
      vi.resetModules();
      vi.stubEnv("NEXT_PUBLIC_BOOKINGS", "1");
      vi.doMock("@/lib/supabase/config", async (importOriginal) => ({ ...(await importOriginal<typeof SupabaseConfig>()), supabaseEnabled: true }));
      vi.doMock("@/lib/supabase/server", () => ({ anonServerSupabase: () => ({ rpc }) }));
      const { loadPublicPage: loadFresh } = await import("./public-page");
      return { loadFresh, rpc };
    }
    const names = (rpc: { mock: { calls: unknown[][] } }) => rpc.mock.calls.map(([name]) => name as string);
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(NOW);
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllEnvs();
      vi.doUnmock("@/lib/supabase/config");
      vi.doUnmock("@/lib/supabase/server");
      vi.resetModules();
    });

    it("reads the feeds, the offer and the hours in public_page_extras(), with the stale window, and never public_event_feeds()", async () => {
      const { loadFresh, rpc } = await loader({ extras: { data: { feeds: feedsAnswer(), offer: OFFER, hours: HOURS }, error: null } });
      const page = await loadFresh("mila");
      expect(cities(eventsOf(page))).toEqual(["Wien", "Graz", "Linz"]);
      expect(page?.booking).toEqual({ offer: OFFER, hours: HOURS });
      expect(names(rpc).sort()).toEqual(["public_page", "public_page_extras"]);
      expect(rpc).toHaveBeenCalledWith("public_page_extras", { handle: "mila", stale_days: FEED_STALE_DAYS });
    });

    it("leads into the flow in the language a translated page is shown in, with that language's words (ADR 0124)", async () => {
      const SERVICE = "11111111-1111-4111-8111-111111111111";
      const offer = { pageAction: true, services: [{ id: SERVICE, title: "Beratung", currency: "EUR", options: [{ id: "o1", minutes: 60, placeId: "p1", priceMode: "fixed", priceCents: 6900 }] }], places: [{ id: "p1", kind: "studio", label: "Studio" }] };
      const { loadFresh } = await loader({ extras: { data: { feeds: null, offer, hours: null }, error: null } });
      const found = await loadFresh("mila");
      if (!found) throw new Error("no page");
      const { withBookingLanguage } = await import("./public-page");
      const action = (page: typeof found) => page.page.blocks.find((block) => block.id === "booking-action") as { title: string; url: string } | undefined;
      expect(new URL(action(found)?.url ?? "", "https://linkyo.app").search).toBe("");
      const english = await withBookingLanguage(found, "en");
      expect(new URL(action(english)?.url ?? "", "https://linkyo.app").searchParams.get("lang")).toBe("en");
      expect(action(english)?.title).not.toBe(action(found)?.title);
      // Drawn again it replaces the first: one action, never two.
      expect(english.page.blocks.filter((block) => block.id === "booking-action")).toHaveLength(1);
      // Without bookings, and on a paused page, nothing is drawn: the same object comes back.
      const without = { ...found, booking: undefined };
      expect(await withBookingLanguage(without, "en")).toBe(without);
      const paused = { ...found, paused: true };
      expect(await withBookingLanguage(paused, "en")).toBe(paused);
    });

    it("carries no offer where SQL gives none (bookings off for the account, the gate closed, a page not public)", async () => {
      const { loadFresh } = await loader({ extras: { data: { feeds: null, offer: null, hours: null }, error: null } });
      const page = await loadFresh("mila");
      expect(page?.booking).toEqual({ offer: null, hours: null });
      expect(cities(eventsOf(page))).toEqual(["Graz"]);
    });

    it("falls back to public_event_feeds() on PGRST202: the tour dates show unchanged and there is no offer; the next renders go there directly", async () => {
      const { loadFresh, rpc } = await loader({ extras: missing, feeds: { data: feedsAnswer(), error: null } });
      const page = await loadFresh("mila");
      expect(cities(eventsOf(page))).toEqual(["Wien", "Graz", "Linz"]);
      expect(page?.booking).toEqual({ offer: null, hours: null });
      expect(names(rpc)).toEqual(["public_page", "public_page_extras", "public_event_feeds"]);
      // A later render (a new request: the per-request cache is not shared) keeps to two calls for a while.
      rpc.mockClear();
      const { loadPublicPage: again } = await import("./public-page");
      expect(again).toBe(loadFresh);
      const next = await loadFresh("anna");
      expect(next?.page.profile.username).toBe("mila");
      expect(names(rpc).sort()).toEqual(["public_event_feeds", "public_page"]);
    });

    it.each([
      ["any other error", { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } }],
      ["an answer that is no object", { data: [1, 2], error: null }],
      ["a rejected request", new Error("fetch failed")],
    ] as const)("still shows the page with its own dates and no offer on %s", async (_case, extras) => {
      const { loadFresh, rpc } = await loader({ extras });
      const page = await loadFresh("mila");
      expect(page?.page.profile.username).toBe("mila");
      expect(cities(eventsOf(page))).toEqual(["Graz"]);
      expect(page?.booking).toEqual({ offer: null, hours: null });
      expect(names(rpc)).not.toContain("public_event_feeds");
    });
  });
});

describe("appointments on the page (ADR 0110 §7)", () => {
  const SERVICE = "11111111-1111-4111-8111-111111111111";
  const OFFER = {
    pageAction: true,
    services: [{ id: SERVICE, title: "Beratung", currency: "EUR", options: [{ id: "o1", minutes: 60, placeId: "p1", priceMode: "fixed", priceCents: 6900 }] }],
    places: [{ id: "p1", kind: "studio", label: "Studio" }],
  };
  const HOURS = { timeZone: "Europe/Berlin", days: [{ weekday: 1, ranges: [[540, 1020]] }] };
  const kinds = { email: "E-Mail", phone: "Anrufen", whatsapp: "WhatsApp", calendar: "Termin buchen", cv: "Lebenslauf", link: "Ansehen" };
  const context = { hosts: ["linkyo.example"], words: { action: "Termin buchen", bar: "Buchen", subtitle: "Freie Zeiten ansehen", kinds } };
  const booking = (extra: Partial<BlockOf<"booking">> = {}): Block => ({ id: "book", type: "booking", visible: true, ...extra }) as Block;
  const own = link("termin", { url: "https://linkyo.example/mila/termin" });
  const ids = (found: ReturnType<typeof toPublicPage>) => found?.page.blocks.map((block) => block.id);

  it("leaves a page with bookings switched off as it was, booking parts and all", () => {
    const raw = { page: page([link("a"), own, booking()]) };
    expect(JSON.stringify(toPublicPage(raw, NOW))).toBe(JSON.stringify(toPublicPage(raw, NOW, [], { booking: undefined, bookingContext: context })));
    // The block is never drawn without a view: blocksShownNow drops it.
    expect(ids(toPublicPage(raw, NOW))).toEqual(["a", "termin"]);
  });

  it("gives a page without any booking part back byte-equal while there is no offer", () => {
    const raw = { page: page([link("a"), link("b")]) };
    expect(JSON.stringify(toPublicPage(raw, NOW, [], { booking: { offer: null, hours: null }, bookingContext: context })?.page)).toBe(JSON.stringify(toPublicPage(raw, NOW)?.page));
  });

  it("puts the derived action first and draws the block's rows while there is an offer", () => {
    const found = toPublicPage({ page: page([link("a"), booking()]) }, NOW, [], { booking: { offer: OFFER, hours: HOURS }, bookingContext: context });
    expect(ids(found)).toEqual(["booking-action", "a", "book"]);
    expect(found?.page.profile.barAction).toBe("booking-action");
    const shown = found?.page.blocks.find((block) => block.id === "book") as { live?: { rows: { href: string }[]; all: string | null } } | undefined;
    expect(shown?.live?.rows.map((row) => row.href)).toEqual([`/mila/termin?service=${SERVICE}&place=p1&minutes=60`]);
    // One booking entry per kind: the hero has the action, so the block has no "Alle freien Termine".
    expect(shown?.live?.all).toBeNull();
  });

  it("takes every way into the flow away when the bookings are switched off, also the creator's own link", () => {
    const found = toPublicPage({ page: { ...page([own, link("a"), booking()]), profile: { ...page([]).profile, barAction: "termin" } } }, NOW, [], { booking: { offer: null, hours: null }, bookingContext: context });
    expect(ids(found)).toEqual(["a"]);
    expect(found?.page.profile).not.toHaveProperty("barAction");
  });

  it("keeps the bar's derived action through the privacy filter when the hero is full", () => {
    const found = toPublicPage({ page: page([link("a"), link("b"), link("c")]) }, NOW, [], { booking: { offer: OFFER, hours: null }, bookingContext: context });
    expect(ids(found)).toEqual(["a", "b", "c"]);
    expect(found?.page.profile.barAction).toBe("booking-action");
    expect((found?.page as { bookingBar?: { url: string } } | undefined)?.bookingBar?.url).toBe("/mila/termin");
  });

  it("keeps a block's hours while the offer is null", () => {
    const found = toPublicPage({ page: page([booking({ hours: true })]) }, NOW, [], { booking: { offer: null, hours: HOURS }, bookingContext: context });
    expect(ids(found)).toEqual(["book"]);
  });

  it("marks the week as opening hours where the answer lists the next real days, and only there (programme D4 item 3)", () => {
    const opening = [{ day: "2027-01-04", ranges: [[540, 1020]] }];
    const week = (hours: Record<string, unknown> | null, extra: Partial<BlockOf<"booking">> = { hours: true }) => {
      const found = toPublicPage({ page: page([booking(extra)]) }, NOW, [], { booking: { offer: OFFER, hours }, bookingContext: context });
      const block = found?.page.blocks.find((candidate) => candidate.id === "book");
      return block ? bookingView(block)?.hours : undefined;
    };
    expect(week({ ...HOURS, opening })).toMatchObject({ zone: "Europe/Berlin", opening: true });
    // Hours the owner did not call opening hours, or an answer of the wrong shape: the week without the line.
    expect(week(HOURS)).toMatchObject({ zone: "Europe/Berlin" });
    expect(week(HOURS)).not.toHaveProperty("opening");
    expect(week({ ...HOURS, opening: true })).not.toHaveProperty("opening");
    // A block that does not list its hours has no line either.
    expect(week({ ...HOURS, opening }, {})).toBeNull();
    expect(week(null)).toBeNull();
  });

  it("never touches a paused page", () => {
    const paused = { ...page([link("a"), booking()]), profile: { ...page([]).profile, visibility: { paused: true } } };
    expect(toPublicPage({ page: paused }, NOW, [], { booking: { offer: OFFER, hours: HOURS }, bookingContext: context })?.page.blocks).toEqual([]);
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
