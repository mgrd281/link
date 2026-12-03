import { describe, expect, it } from "vitest";

import {
  handleFromUrl,
  hasAudience,
  isKitOn,
  kitChecklist,
  kitContactAction,
  kitEmail,
  kitQuotes,
  kitReadiness,
  kitStale,
  kitStatus,
  kitWork,
  reachGroups,
  storedKit,
  suggestCollabs,
  suggestReach,
} from "../src/media-kit";
import { blockActive } from "../src/project";
import { defaultMetric, MEDIA_KIT_PLATFORMS } from "../src/rules";
import { isBlockActive, type Block, type BlockOf, type MediaKit, type MediaKitReach, type Page } from "../src/schema";

const now = new Date("2026-12-01T12:00:00Z");
const picture = (src: string) => ({ src, alt: "" });
const profile = { username: "mila", displayName: "Mila Hart", bio: "Hi", avatar: picture("sample:a"), verified: false, locale: "en" as const };
const page = (blocks: Block[], mediaKit?: MediaKit): Page => ({ profile: { ...profile, ...(mediaKit ? { mediaKit } : {}) }, blocks });
const base = { visible: true, highlight: false };

const link = (id: string, url: string, extra: Partial<BlockOf<"link">> = {}): Block => ({ ...base, id, type: "link", title: id, url, ...extra });
const contact = (primary: string, links: { kind: "email" | "calendar"; url: string }[] = [], extra: Partial<BlockOf<"contact">> = {}): Block => ({
  ...base,
  id: "contact",
  type: "contact",
  title: "Work with me",
  primary: { label: "Write", url: primary },
  links,
  ...extra,
});

const account = (id: string, extra: Partial<MediaKitReach> = {}): MediaKitReach => ({ id, platform: "instagram", handle: `@${id}`, metric: "followers", value: 1000, ...extra });

describe("whether the kit is shown", () => {
  it("needs the owner's switch and a page that is not paused", () => {
    expect(isKitOn({ mediaKit: { on: true } })).toBe(true);
    expect(isKitOn({ mediaKit: {} })).toBe(false);
    expect(isKitOn({ mediaKit: { on: false } })).toBe(false);
    expect(isKitOn({})).toBe(false);
    expect(isKitOn({ mediaKit: { on: true }, visibility: { paused: true } })).toBe(false);
    expect(isKitOn({ mediaKit: { on: true }, visibility: { paused: false } })).toBe(true);
  });
});

describe("the address brands write to", () => {
  const mailLink = link("mail", "mailto:links@example.com");

  it("takes the kit's own first, then the contact block's action, its e-mail links, then e-mail links on the page", () => {
    const blocks = [mailLink, contact("mailto:primary@example.com", [{ kind: "email", url: "mailto:second@example.com" }])];
    expect(kitEmail(page(blocks, { email: "kit@example.com" }), now)).toBe("kit@example.com");
    expect(kitEmail(page(blocks), now)).toBe("primary@example.com");
    expect(kitEmail(page([mailLink, contact("https://cal.example.com/mila", [{ kind: "email", url: "mailto:second@example.com" }])]), now)).toBe("second@example.com");
    expect(kitEmail(page([mailLink, contact("https://cal.example.com/mila")]), now)).toBe("links@example.com");
    expect(kitEmail(page([link("site", "https://example.com"), mailLink, link("later", "mailto:later@example.com")]), now)).toBe("links@example.com");
  });

  it("is bare: its query dropped, percent-decoded", () => {
    expect(kitEmail(page([link("m", "mailto:Info%40Buchan-Official.com?subject=Hi&body=Hello")]), now)).toBe("Info@Buchan-Official.com");
    expect(kitEmail(page([link("m", "MAILTO:mila@example.com?cc=boss@example.com")]), now)).toBe("mila@example.com");
  });

  it("skips what is not one address, and what is not shown", () => {
    const blocks = [link("bad", "mailto:a@b.com,c@d.com"), link("broken", "mailto:%E0%A4%A"), link("hidden", "mailto:hidden@example.com", { visible: false }), link("good", "mailto:good@example.com")];
    expect(kitEmail(page(blocks), now)).toBe("good@example.com");
    expect(kitEmail(page([link("inject", "mailto:a@example.com%0ABcc:b@example.com")]), now)).toBeNull();
    expect(kitEmail(page([contact("mailto:x@example.com", [], { visible: false })]), now)).toBeNull();
    expect(kitEmail(page([link("site", "https://example.com")]), now)).toBeNull();
  });

  it("offers the contact block's own way in beside it only when that is not an e-mail", () => {
    expect(kitContactAction(page([contact("https://cal.example.com/mila")]), now)?.url).toBe("https://cal.example.com/mila");
    expect(kitContactAction(page([contact("mailto:mila@example.com")]), now)).toBeNull();
    expect(kitContactAction(page([]), now)).toBeNull();
  });

  it("shows the availability until its last day", () => {
    expect(kitStatus({ status: "Booking for March", statusUntil: "2026-12-01" }, now)).toBe("Booking for March");
    expect(kitStatus({ status: "Booking for March", statusUntil: "2026-11-30" }, now)).toBeNull();
    expect(kitStatus({ status: "  " }, now)).toBeNull();
    expect(kitStatus(undefined, now)).toBeNull();
  });
});

describe("the kit's selected work", () => {
  const video: Block = { ...base, id: "v", type: "video", title: "A week in Scotland", provider: "youtube", url: "https://www.youtube.com/watch?v=abc", poster: picture("https://i.ytimg.com/vi/abc/maxresdefault.jpg") };
  const shorts: Block = {
    ...base,
    id: "s",
    type: "shorts",
    title: "Shorts",
    items: [
      { title: "Waterproof?", url: "https://www.youtube.com/shorts/one", poster: picture("https://i.ytimg.com/vi/one/oar2.jpg") },
      { title: "", url: "https://www.youtube.com/shorts/two", poster: { src: "https://i.ytimg.com/vi/two/oar2.jpg", alt: "The print when wet", focal: [0.4, 0.2] } },
    ],
  };
  const project = (extra: Partial<BlockOf<"project">> = {}): Block => ({ ...base, id: "p", type: "project", slug: "tidewatch", title: "Tidewatch", summary: "Tides.", ...extra });
  const card = (extra: Partial<BlockOf<"card">> = {}): Block => ({ ...base, id: "c", type: "card", title: "It looks plain", url: "https://buchan.store/products/jacket", image: picture("https://cdn.shopify.com/a.jpg"), ...extra });

  it("reads videos, one item of a shorts block, projects and cards with a picture, in the creator's order", () => {
    const work = kitWork(
      page([video, shorts, project({ cover: picture("sample:cover"), story: { about: "More to read." } }), card()], {
        work: [{ block: "c" }, { block: "s", item: "https://www.youtube.com/shorts/one" }, { block: "s", item: "https://www.youtube.com/shorts/two" }, { block: "v" }, { block: "p" }],
      }),
      { base: "/mila", now },
    );
    expect(work.map((tile) => [tile.key, tile.title, tile.href, tile.platform])).toEqual([
      ["c", "It looks plain", "https://buchan.store/products/jacket", "buchan.store"],
      ["s https://www.youtube.com/shorts/one", "Waterproof?", "https://www.youtube.com/shorts/one", "youtube"],
      ["s https://www.youtube.com/shorts/two", "The print when wet", "https://www.youtube.com/shorts/two", "youtube"],
      ["v", "A week in Scotland", "https://www.youtube.com/watch?v=abc", "youtube"],
      ["p", "Tidewatch", "/mila/tidewatch", null],
    ]);
    // A short's poster keeps the top third in the tile, unless the creator set a focal point.
    expect(work[1]?.image.focal).toEqual([0.5, 0.35]);
    expect(work[2]?.image.focal).toEqual([0.4, 0.2]);
    expect(work.every((tile) => tile.blockId === tile.key.split(" ")[0])).toBe(true);
  });

  it("leads a project where its card leads, and shows its first shown picture without a cover", () => {
    const linked = project({ links: [{ url: "https://github.com/mila/tidewatch" }], pictures: [{ image: { src: "sample:chart", alt: "A tide chart" } }] });
    const [tile] = kitWork(page([linked], { work: [{ block: "p" }] }), { base: "/mila", now });
    expect(tile?.href).toBe("https://github.com/mila/tidewatch");
    expect(tile?.platform).toBe("github");
    expect(tile?.image.src).toBe("sample:chart");
    // A picture still waiting for its description is not shown, so not in the tile either.
    const waiting = project({ story: { about: "More." }, pictures: [{ image: { src: "sample:wait", alt: "" } }, { image: { src: "sample:shown", alt: "A tide chart" } }] });
    expect(kitWork(page([waiting], { work: [{ block: "p" }] }), { base: "/en/p/mila", now }).map((item) => [item.href, item.image.src])).toEqual([["/en/p/mila/tidewatch", "sample:shown"]]);
    // A project that leads nowhere, or has no picture, is no tile.
    expect(kitWork(page([project({ cover: picture("sample:c") })], { work: [{ block: "p" }] }), { base: "/mila", now })).toEqual([]);
    expect(kitWork(page([project({ links: [{ url: "https://example.com" }] })], { work: [{ block: "p" }] }), { base: "/mila", now })).toEqual([]);
  });

  it("skips what is gone, switched off, out of schedule, without a picture, of another type, or there already", () => {
    const blocks: Block[] = [
      video,
      card({ id: "hidden", visible: false }),
      card({ id: "later", schedule: { from: "2027-01-01T00:00:00Z" } }),
      card({ id: "bare", image: { src: "none:", alt: "" } }),
      card({ id: "mail", url: "mailto:mila@example.com" }),
      shorts,
      link("l", "https://example.com"),
    ];
    const refs = [{ block: "gone" }, { block: "hidden" }, { block: "later" }, { block: "bare" }, { block: "mail" }, { block: "l" }, { block: "s" }, { block: "s", item: "https://www.youtube.com/shorts/none" }, { block: "v" }, { block: "v", item: "https://x.example" }];
    expect(kitWork(page(blocks, { work: refs }), { base: "/mila", now }).map((tile) => tile.key)).toEqual(["v"]);
    expect(kitWork(page(blocks), { base: "/mila", now })).toEqual([]);
  });

  it("names the testimonials' quotes block while it is shown", () => {
    const quotes: Block = { ...base, id: "q", type: "quotes", items: [{ text: "Great.", name: "A. B.", role: "Brand lead", consent: true }] };
    expect(kitQuotes(page([quotes], { quotes: "q" }), now)?.id).toBe("q");
    expect(kitQuotes(page([{ ...quotes, visible: false }], { quotes: "q" }), now)).toBeNull();
    expect(kitQuotes(page([video], { quotes: "v" }), now)).toBeNull();
    expect(kitQuotes(page([quotes]), now)).toBeNull();
  });
});

describe("readiness, freshness and the checklist", () => {
  it("is ready with an address and an account with its number", () => {
    const mail = link("m", "mailto:mila@example.com");
    expect(kitReadiness(page([mail], { reach: [account("a")] }), now)).toEqual({ email: true, reach: true });
    expect(kitReadiness(page([], { reach: [account("a", { value: undefined })] }), now)).toEqual({ email: false, reach: false });
    expect(kitReadiness(page([], { email: "kit@example.com" }), now)).toEqual({ email: true, reach: false });
  });

  it("asks for fresh numbers after 90 days", () => {
    expect(kitStale({ reachAsOf: "2026-09-02" }, now)).toBe(false);
    expect(kitStale({ reachAsOf: "2026-09-01" }, now)).toBe(true);
    expect(kitStale({}, now)).toBe(false);
    expect(kitStale(undefined, now)).toBe(false);
    // Days are Berlin's: 23:30 UTC on 1 Dec is already 2 Dec there.
    expect(kitStale({ reachAsOf: "2026-09-02" }, new Date("2026-12-01T23:30:00Z"))).toBe(true);
  });

  it("lists what brands look for, part by part", () => {
    const card: Block = { ...base, id: "c", type: "card", title: "Work", url: "https://example.com", image: picture("sample:c") };
    expect(kitChecklist(page([card]), now)).toEqual({ reach: false, collabs: false, work: false, offer: false, audience: false });
    const kit: MediaKit = { reach: [account("a")], collabs: [{ id: "c", brand: "KBC" }], work: [{ block: "c" }], offers: [{ id: "o", title: "Video" }], audience: { engagement: 4 } };
    expect(kitChecklist(page([card], kit), now)).toEqual({ reach: true, collabs: true, work: true, offer: true, audience: true });
    expect(hasAudience({ platform: "instagram", asOf: "2026-11-01" })).toBe(false);
    expect(hasAudience({ countries: [{ code: "BE", share: 40 }] })).toBe(true);
  });
});

describe("the reach groups", () => {
  it("are one untitled group without any group", () => {
    expect(reachGroups({ reach: [account("a"), account("b")] }, "Mila Hart", "public")).toEqual([{ title: null, items: [account("a"), account("b")] }]);
    expect(reachGroups({}, "Mila Hart", "owner")).toEqual([]);
  });

  it("put the creator's own accounts first under the page's name, then each group as it first appears", () => {
    const reach = [account("brand-ig", { group: "BUCHAN" }), account("own"), account("other", { group: "Studio" }), account("brand-tt", { group: "buchan" })];
    expect(reachGroups({ reach }, "Elijah Buchan", "public").map((group) => [group.title, group.items.map((item) => item.id)])).toEqual([
      ["Elijah Buchan", ["own"]],
      ["BUCHAN", ["brand-ig", "brand-tt"]],
      ["Studio", ["other"]],
    ]);
    // Without own accounts there is no empty group.
    expect(reachGroups({ reach: [account("brand", { group: "BUCHAN" })] }, "Elijah Buchan", "public").map((group) => group.title)).toEqual(["BUCHAN"]);
  });

  it("show an account without its number only to its owner", () => {
    const reach = [account("tiktok"), account("youtube", { value: undefined }), account("brand", { group: "BUCHAN", value: undefined })];
    expect(reachGroups({ reach }, "Elijah Buchan", "public")).toEqual([{ title: null, items: [account("tiktok")] }]);
    expect(reachGroups({ reach }, "Elijah Buchan", "preview")).toEqual([{ title: null, items: [account("tiktok")] }]);
    expect(reachGroups({ reach }, "Elijah Buchan", "owner").map((group) => [group.title, group.items.map((item) => item.id)])).toEqual([
      ["Elijah Buchan", ["tiktok", "youtube"]],
      ["BUCHAN", ["brand"]],
    ]);
  });
});

describe("suggestions from the page", () => {
  it("make a display handle from a profile's address", () => {
    expect(handleFromUrl("instagram", "https://www.instagram.com/elijah_buchan/")).toBe("@elijah_buchan");
    expect(handleFromUrl("x", "https://x.com/mila?lang=de")).toBe("@mila");
    expect(handleFromUrl("threads", "https://www.threads.net/@mila")).toBe("@mila");
    expect(handleFromUrl("threads", "https://www.threads.com/mila")).toBe("@mila");
    expect(handleFromUrl("tiktok", "https://www.tiktok.com/@elijah_buchan")).toBe("@elijah_buchan");
    expect(handleFromUrl("youtube", "https://www.youtube.com/@elijahbuchan")).toBe("@elijahbuchan");
    expect(handleFromUrl("youtube", "https://www.youtube.com/channel/UCnaoQIlhW3dd4JwL8ktNH_g")).toBe("UCnaoQIlhW3dd4JwL8ktNH_g");
    expect(handleFromUrl("youtube", "https://www.youtube.com/c/MilaHart/videos")).toBe("MilaHart");
    expect(handleFromUrl("youtube", "https://www.youtube.com/user/milahart")).toBe("milahart");
    expect(handleFromUrl("twitch", "https://www.twitch.tv/mila")).toBe("mila");
    expect(handleFromUrl("kick", "https://kick.com/mila")).toBe("mila");
    // Bluesky writes its handles with an "@", as the dashboard's sheet does; a DID is an id and stays bare.
    expect(handleFromUrl("bluesky", "https://bsky.app/profile/mila.bsky.social")).toBe("@mila.bsky.social");
    expect(handleFromUrl("bluesky", "https://bsky.app/profile/mila.bsky.social/post/3kq2a")).toBe("@mila.bsky.social");
    expect(handleFromUrl("bluesky", "https://bsky.app/profile/did:plc:z72i7hdynmk6r22z27h6tvur")).toBe("did:plc:z72i7hdynmk6r22z27h6tvur");
    expect(handleFromUrl("spotify", "https://open.spotify.com/artist/4Z8W4fKeB5YxbusRsdQVPb")).toBe("4Z8W4fKeB5YxbusRsdQVPb");
    expect(handleFromUrl("github", "https://github.com/")).toBe("github.com");
    expect(handleFromUrl("telegram", "not an address")).toBe("not an address");
  });

  it("name each platform's audience", () => {
    expect(MEDIA_KIT_PLATFORMS.map((platform) => [platform, defaultMetric(platform)]).filter(([, metric]) => metric !== "followers")).toEqual([
      ["youtube", "subscribers"],
      ["spotify", "listeners"],
      ["telegram", "subscribers"],
    ]);
  });

  it("take the page's social profiles the kit does not list yet, without numbers", () => {
    const socials: Block = {
      ...base,
      id: "socials",
      type: "socials",
      items: [
        { platform: "instagram", url: "https://www.instagram.com/elijah_buchan/" },
        { platform: "tiktok", url: "https://www.tiktok.com/@elijah_buchan" },
        { platform: "youtube", url: "https://www.youtube.com/@elijahbuchan" },
        { platform: "whatsapp", url: "https://wa.me/49123" },
        { platform: "email", url: "mailto:mila@example.com" },
        { platform: "instagram", url: "https://instagram.com/elijah_buchan" },
      ],
    };
    const listed: MediaKit = { reach: [account("tiktok", { platform: "tiktok", handle: "@Elijah_Buchan" })] };
    expect(suggestReach(page([socials], listed), now)).toEqual([
      { platform: "instagram", handle: "@elijah_buchan", url: "https://www.instagram.com/elijah_buchan/", metric: "followers" },
      { platform: "youtube", handle: "@elijahbuchan", url: "https://www.youtube.com/@elijahbuchan", metric: "subscribers" },
    ]);
    expect(suggestReach(page([{ ...socials, visible: false }]), now)).toEqual([]);
    // Only as many as still fit.
    const full: MediaKit = { reach: Array.from({ length: 7 }, (_, index) => account(`a${String(index)}`, { platform: "x" })) };
    expect(suggestReach(page([socials], full), now)).toHaveLength(1);
  });

  it("take collaborations from brands and projects, once per brand, never a confidential client", () => {
    const brands: Block = { ...base, id: "b", type: "brands", columns: 2, items: [{ name: "Joost Klein", role: "Custom shoes" }, { name: "KBC", role: "" }, { name: "kbc", role: "Again" }] };
    const projects: Block[] = [
      { ...base, id: "p1", type: "project", slug: "capsule", title: "Capsule collection", summary: "13 stores.", client: "America Today", year: { from: 2025 } },
      { ...base, id: "p2", type: "project", slug: "secret", title: "Secret", summary: "Hush.", confidential: true },
      { ...base, id: "p3", type: "project", slug: "again", title: "Again", summary: "Twice.", client: "JOOST KLEIN" },
      { ...base, id: "p4", type: "project", slug: "off", title: "Off", summary: "Off.", client: "Hidden Co", visible: false },
    ];
    expect(suggestCollabs(page([brands, ...projects], { collabs: [{ id: "x", brand: "Nike" }] }), now)).toEqual([
      { brand: "Joost Klein", work: "Custom shoes" },
      { brand: "KBC" },
      { brand: "America Today", work: "Capsule collection", year: 2025 },
    ]);
    expect(suggestCollabs(page([brands], { collabs: [{ id: "x", brand: "joost klein" }] }), now).map((collab) => collab.brand)).toEqual(["KBC"]);
  });
});

describe("what is stored", () => {
  it("leaves out empty texts and lists, entries that would not parse, and the defaults", () => {
    const kit: MediaKit = {
      on: false,
      footerLink: true,
      headline: true,
      currency: "EUR",
      vat: "plus",
      intro: "  ",
      topics: [],
      email: "",
      reach: [account("a", { note: "", group: " " }), account("b", { handle: "" })],
      collabs: [{ id: "c", brand: "KBC", work: "" }],
      offers: [],
      audience: { countries: [], women: undefined },
    };
    expect(storedKit(kit)).toEqual({ reach: [account("a")], collabs: [{ id: "c", brand: "KBC" }] });
    expect(Object.keys(storedKit(kit)?.reach?.[0] ?? {})).not.toContain("note");
    expect(storedKit({ on: false })).toBeUndefined();
    expect(storedKit(undefined)).toBeUndefined();
  });

  it("keeps what differs from the defaults", () => {
    const kit: MediaKit = { on: true, footerLink: false, headline: false, currency: "CHF", vat: "incl", reachAsOf: "2026-11-29", audience: { asOf: "2026-11-29" } };
    expect(storedKit(kit)).toEqual(kit);
  });
});

describe("blockActive", () => {
  it("is the schema's isBlockActive without Zod", () => {
    const blocks: Block[] = [
      link("on", "https://example.com"),
      link("off", "https://example.com", { visible: false }),
      link("soon", "https://example.com", { schedule: { from: "2027-01-01T00:00:00Z" } }),
      link("over", "https://example.com", { schedule: { until: "2026-11-30T00:00:00Z" } }),
    ];
    for (const block of blocks) expect(blockActive(block, now), block.id).toBe(isBlockActive(block, now));
  });
});
