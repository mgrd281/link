import { describe, expect, it } from "vitest";

import { CURRENCIES, MEDIA_KIT_LIMITS } from "../src/rules";
import { blockSchema, mediaKitAudienceSchema, mediaKitSchema, pageSchema, profileSchema } from "../src/schema";

const avatar = { src: "/a.jpg", alt: "" };
const profile = { username: "mila", displayName: "Mila", bio: "Hi", avatar, locale: "de" as const };

const account = (id: string, extra: Record<string, unknown> = {}) => ({ id, platform: "instagram", handle: `@${id}`, metric: "followers", value: 1000, ...extra });
const collab = (id: string, extra: Record<string, unknown> = {}) => ({ id, brand: `Brand ${id}`, ...extra });
const offer = (id: string, extra: Record<string, unknown> = {}) => ({ id, title: `Service ${id}`, ...extra });

const full = {
  on: true,
  footerLink: false,
  headline: false,
  intro: "Rain jackets whose print only shows in the rain.",
  topics: ["Fashion", "Outdoor"],
  languages: ["en", "nl"],
  reachAsOf: "2026-11-29",
  reach: [
    account("tiktok", { platform: "tiktok", url: "https://www.tiktok.com/@mila", extra: { metric: "likes", value: 2_500_000 }, note: "Mostly outfits" }),
    account("brand", { group: "BUCHAN", url: "https://www.instagram.com/buchan/" }),
    { id: "youtube", platform: "youtube", handle: "@mila", metric: "subscribers" },
  ],
  audience: {
    platform: "instagram",
    asOf: "2026-11-20",
    countries: [
      { code: "BE", share: 41 },
      { code: "NL", share: 22.5 },
    ],
    ages: [
      { band: "18-24", share: 48 },
      { band: "25-34", share: 31 },
    ],
    women: 58,
    men: 40,
    engagement: 4.2,
  },
  collabs: [collab("a", { work: "Capsule collection", year: 2025, url: "https://example.com/capsule" })],
  work: [{ block: "shorts", item: "https://www.youtube.com/shorts/abc" }, { block: "rain-test" }],
  offers: [offer("video", { detail: "One video, 30–60 s", from: 1200 }), offer("design")],
  currency: "CHF",
  vat: "none",
  quotes: "quotes",
  email: "info@example.com",
  representedBy: "Studio Agency",
  reply: "Within 2 working days",
  status: "Booking for March 2027",
  statusUntil: "2027-03-31",
};

const kitOf = (value: unknown) => profileSchema.parse({ ...profile, mediaKit: value }).mediaKit;

describe("the media kit's data (ADR 0095)", () => {
  it("is optional, and a full kit parses as it is", () => {
    expect(pageSchema.parse({ profile, blocks: [] }).profile.mediaKit).toBeUndefined();
    expect(kitOf(full)).toEqual(full);
  });

  it("fills in no defaults: what is absent stays absent", () => {
    const kit = kitOf({});
    expect(kit).toEqual({});
    for (const key of ["on", "footerLink", "headline", "currency", "vat", "reach", "email"] as const) expect(kit && key in kit, key).toBe(false);
  });

  it("drops a kit that is not an object, and the profile still parses", () => {
    for (const value of ["on", 1, true, null, [full]]) {
      const parsed = profileSchema.safeParse({ ...profile, mediaKit: value });
      expect(parsed.success).toBe(true);
      expect(parsed.data?.mediaKit).toBeUndefined();
      expect(parsed.data?.displayName).toBe("Mila");
    }
  });

  it("drops a bad field on its own", () => {
    const kit = kitOf({ ...full, on: "yes", intro: 12, currency: "JPY", vat: "some", email: "nobody", reachAsOf: "29.11.2026", reach: "many", audience: "young" });
    expect(kit?.on).toBeUndefined();
    expect(kit?.intro).toBeUndefined();
    expect(kit?.currency).toBeUndefined();
    expect(kit?.vat).toBeUndefined();
    expect(kit?.email).toBeUndefined();
    expect(kit?.reachAsOf).toBeUndefined();
    expect(kit?.reach).toBeUndefined();
    expect(kit?.audience).toBeUndefined();
    expect(kit?.collabs).toEqual(full.collabs);
  });

  it("drops a bad entry of a list alone, a later duplicate, and keeps the first entries of a longer list", () => {
    const reach = kitOf({ reach: [account("a"), { ...account("b"), platform: "myspace" }, account("c"), account("a", { handle: "@again" })] })?.reach;
    expect(reach?.map((entry) => entry.id)).toEqual(["a", "c"]);
    expect(reach?.[0]?.handle).toBe("@a");
    const many = (count: number, make: (id: string) => object) => Array.from({ length: count }, (_, index) => make(`i${String(index)}`));
    expect(kitOf({ reach: many(9, account) })?.reach).toHaveLength(MEDIA_KIT_LIMITS.reach);
    expect(kitOf({ reach: many(9, account) })?.reach?.at(-1)?.id).toBe("i7");
    expect(kitOf({ collabs: many(13, collab) })?.collabs).toHaveLength(12);
    expect(kitOf({ offers: many(7, offer) })?.offers).toHaveLength(6);
    expect(kitOf({ work: many(9, (id) => ({ block: id })) })?.work).toHaveLength(8);
    // The same work twice (block and item) is one; the same block with another item is another.
    expect(kitOf({ work: [{ block: "s", item: "https://a.example/1" }, { block: "s", item: "https://a.example/1" }, { block: "s", item: "https://a.example/2" }] })?.work).toHaveLength(2);
    // Topics count once whatever their case.
    expect(kitOf({ topics: ["Fashion", "fashion", "Travel", "", "x".repeat(25)] })?.topics).toEqual(["Fashion", "Travel"]);
  });

  it("holds every text to its length", () => {
    const fits = (value: Record<string, unknown>) => kitOf(value);
    expect(fits({ reach: [account("a", { handle: "h".repeat(40) })] })?.reach).toHaveLength(1);
    expect(fits({ reach: [account("a", { handle: "h".repeat(41) })] })?.reach).toEqual([]);
    expect(fits({ reach: [account("a", { group: "g".repeat(32) })] })?.reach).toHaveLength(1);
    expect(fits({ reach: [account("a", { group: "g".repeat(33) })] })?.reach).toEqual([]);
    expect(fits({ reach: [account("a", { note: "n".repeat(32) })] })?.reach).toHaveLength(1);
    expect(fits({ reach: [account("a", { note: "n".repeat(33) })] })?.reach).toEqual([]);
    expect(fits({ collabs: [collab("a", { brand: "b".repeat(80), work: "w".repeat(80) })] })?.collabs).toHaveLength(1);
    expect(fits({ collabs: [collab("a", { brand: "b".repeat(81) })] })?.collabs).toEqual([]);
    expect(fits({ collabs: [collab("a", { work: "w".repeat(81) })] })?.collabs).toEqual([]);
    expect(fits({ offers: [offer("a", { title: "t".repeat(60), detail: "d".repeat(140) })] })?.offers).toHaveLength(1);
    expect(fits({ offers: [offer("a", { title: "t".repeat(61) })] })?.offers).toEqual([]);
    expect(fits({ offers: [offer("a", { detail: "d".repeat(141) })] })?.offers).toEqual([]);
    expect(fits({ representedBy: "r".repeat(60) })?.representedBy).toBe("r".repeat(60));
    expect(fits({ representedBy: "r".repeat(61) })?.representedBy).toBeUndefined();
    expect(fits({ reply: "r".repeat(80), status: "s".repeat(40) })).toEqual({ reply: "r".repeat(80), status: "s".repeat(40) });
    expect(fits({ reply: "r".repeat(81), status: "s".repeat(41) })).toEqual({});
    expect(fits({ intro: "i".repeat(280) })?.intro).toHaveLength(280);
    expect(fits({ intro: "i".repeat(281) })?.intro).toBeUndefined();
    expect(fits({ topics: ["a", "b", "c", "d", "e", "f"] })?.topics).toEqual(["a", "b", "c", "d", "e"]);
    expect(fits({ topics: ["t".repeat(24), "t".repeat(25)] })?.topics).toEqual(["t".repeat(24)]);
    expect(fits({ languages: ["en", "de", "nl", "fr", "ar"] })?.languages).toEqual(["en", "de", "nl", "fr"]);
    expect(fits({ languages: ["EN", "eng", "de"] })?.languages).toEqual(["de"]);
  });

  it("holds numbers to whole, non-negative values under their caps", () => {
    const value = (v: unknown) => kitOf({ reach: [account("a", { value: v })] })?.reach?.length;
    expect(value(MEDIA_KIT_LIMITS.count)).toBe(1);
    expect(value(MEDIA_KIT_LIMITS.count + 1)).toBe(0);
    expect(value(83.5)).toBe(0);
    expect(value(-1)).toBe(0);
    expect(value("83117")).toBe(0);
    const from = (v: unknown) => kitOf({ offers: [offer("a", { from: v })] })?.offers?.length;
    expect(from(MEDIA_KIT_LIMITS.amount)).toBe(1);
    expect(from(MEDIA_KIT_LIMITS.amount + 1)).toBe(0);
    expect(from(99.5)).toBe(0);
    expect(kitOf({ collabs: [collab("a", { year: 1949 })] })?.collabs).toEqual([]);
  });

  it("links only to web addresses up to 2,048 characters, and writes only to a well-formed e-mail", () => {
    const url = (u: string) => kitOf({ reach: [account("a", { url: u })] })?.reach?.length;
    expect(url("https://www.instagram.com/mila/")).toBe(1);
    expect(url("mailto:mila@example.com")).toBe(0);
    expect(url("javascript:alert(1)")).toBe(0);
    expect(url(`https://example.com/${"a".repeat(2048 - 20)}`)).toBe(1);
    expect(url(`https://example.com/${"a".repeat(2048 - 19)}`)).toBe(0);
    expect(kitOf({ collabs: [collab("a", { url: "tel:+491234" })] })?.collabs).toEqual([]);
    expect(kitOf({ work: [{ block: "s", item: "javascript:alert(1)" }] })?.work).toEqual([]);
    expect(kitOf({ email: "info@buchan-official.com" })?.email).toBe("info@buchan-official.com");
    for (const email of ["info@", "a b@example.com", "info@example.com\nBcc: x@y.z", `${"a".repeat(245)}@example.com`]) expect(kitOf({ email })?.email, email).toBeUndefined();
  });

  it("drops a list of shares over 100 % alone, and women and men over 100 % together", () => {
    const audience = mediaKitAudienceSchema.parse({
      countries: [
        { code: "BE", share: 70 },
        { code: "NL", share: 40 },
      ],
      ages: [{ band: "18-24", share: 50 }],
      women: 60,
      men: 50,
      engagement: 3,
    });
    expect(audience).toEqual({ ages: [{ band: "18-24", share: 50 }], engagement: 3 });
    // Rounding is fine: 100.5 at most.
    expect(mediaKitAudienceSchema.parse({ women: 50.3, men: 50.2 })).toEqual({ women: 50.3, men: 50.2 });
    // A bad entry drops alone; an empty list is absent; a share is 0–100.
    expect(mediaKitAudienceSchema.parse({ countries: [{ code: "be", share: 10 }, { code: "BE", share: 10 }, { code: "BE", share: 5 }], ages: [{ band: "65+", share: 1 }], engagement: 101 })).toEqual({
      countries: [{ code: "BE", share: 10 }],
    });
    expect(kitOf({ audience: { women: "half" } })?.audience).toEqual({});
  });

  it("keeps the product block's currencies as they were", () => {
    expect(CURRENCIES).toEqual(["EUR", "USD", "GBP", "CHF"]);
    const product = { id: "p", type: "product", visible: true, highlight: false, title: "Mug", price: 12, url: "https://example.com/mug", image: avatar };
    for (const currency of CURRENCIES) expect(blockSchema.safeParse({ ...product, currency }).success, currency).toBe(true);
    expect(blockSchema.safeParse({ ...product, currency: "JPY" }).success).toBe(false);
  });

  it("keeps the profile's own ids free: no block id starts with \"profile.\"", () => {
    const link = { type: "link", visible: true, highlight: false, title: "Shop", url: "https://example.com" };
    expect(pageSchema.safeParse({ profile, blocks: [{ ...link, id: "shop" }] }).success).toBe(true);
    expect(pageSchema.safeParse({ profile, blocks: [{ ...link, id: "profile.mediaKit" }] }).success).toBe(false);
    expect(pageSchema.safeParse({ profile, blocks: [{ ...link, id: "profile.anything" }] }).success).toBe(false);
  });

  it("parses on its own as well", () => {
    expect(mediaKitSchema.parse(full)).toEqual(full);
  });
});
