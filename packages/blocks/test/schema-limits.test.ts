import { describe, expect, it } from "vitest";

import { MAX_EVENT_DATES, MAX_GALLERY_IMAGES } from "../src/rules";
import { blockSchema, pageSchema, type BlockOf } from "../src/schema";

const base = { visible: true, highlight: false } as const;
const profile = { username: "mila", displayName: "Mila Aurel", bio: "", avatar: { src: "/a.jpg", alt: "" }, locale: "de" as const };

/** A gallery of `count` photos; two of them share a source, as a picture picked twice in the demo does. */
const gallery = (count: number): BlockOf<"gallery"> => ({
  ...base,
  id: "gallery",
  type: "gallery",
  images: Array.from({ length: count }, (_, index) => ({ src: `https://media.example.com/m/photo-${String(index % 49)}.jpg`, alt: `Foto ${String(index + 1)}` })),
});

/** An events block of `count` dates: every third day from 3 January 2027, a matinee and an evening show in one city. */
const events = (count: number): BlockOf<"events"> => ({
  ...base,
  id: "tour",
  type: "events",
  items: Array.from({ length: count }, (_, index) => ({
    date: new Date(Date.UTC(2027, 0, 3 + Math.floor(index / 2) * 3)).toISOString().slice(0, 10),
    city: ["Leipzig", "Köln", "Wien"][Math.floor(index / 2) % 3] ?? "Leipzig",
    venue: "Werk 2",
    url: `https://tickets.example.com/show/${String(index + 1)}`,
    status: index % 7 === 0 ? ("soldout" as const) : ("onsale" as const),
    time: index % 2 === 0 ? "15:00" : "20:00",
  })),
});

const issues = (block: unknown) => {
  const parsed = blockSchema.safeParse(block);
  return parsed.success ? [] : parsed.error.issues.map((issue) => ({ code: issue.code, path: issue.path.join(".") }));
};

/** ADR 0096: one cap each, in rules.ts, the same for every plan. */
describe("the caps of the list blocks", () => {
  it("are 50 photos and 100 dates", () => {
    expect(MAX_GALLERY_IMAGES).toBe(50);
    expect(MAX_EVENT_DATES).toBe(100);
  });

  it("let a gallery hold 50 photos and not 51", () => {
    expect(issues(gallery(MAX_GALLERY_IMAGES))).toEqual([]);
    expect(issues(gallery(MAX_GALLERY_IMAGES + 1))).toEqual([{ code: "too_big", path: "images" }]);
    // At least one photo, as before.
    expect(issues(gallery(0))).toEqual([{ code: "too_small", path: "images" }]);
  });

  it("let an events block hold 100 dates and not 101", () => {
    expect(issues(events(MAX_EVENT_DATES))).toEqual([]);
    expect(issues(events(MAX_EVENT_DATES + 1))).toEqual([{ code: "too_big", path: "items" }]);
    // At least one date without a feed (ADR 0104: a block with a feed may have none of its own).
    expect(issues(events(0))).toEqual([{ code: "custom", path: "items" }]);
  });

  it("let a page hold a full gallery and a full date list", () => {
    const page = pageSchema.parse({ profile, blocks: [gallery(MAX_GALLERY_IMAGES), events(MAX_EVENT_DATES)] });
    const [photos, dates] = page.blocks;
    expect(photos?.type === "gallery" ? photos.images : []).toHaveLength(50);
    expect(dates?.type === "events" ? dates.items : []).toHaveLength(100);
  });
});
