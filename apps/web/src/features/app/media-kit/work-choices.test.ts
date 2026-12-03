import type { Block, BlockOf, MediaKit, Page } from "@linkyo/blocks";
import { MEDIA_KIT_LIMITS } from "@linkyo/blocks/rules";
import { describe, expect, it } from "vitest";

import { seedCollabs, seedReach } from "./seeds";
import { chosenWork, moveWork, savedWork, toggleWork, workChoices, workRefKey } from "./work-choices";

const now = new Date("2026-12-02T12:00:00Z");
const picture = (src: string) => ({ src, alt: "" });
const base = { visible: true, highlight: false };
const profile = { username: "mila", displayName: "Mila Aurel", bio: "Hi", avatar: picture("sample:a"), verified: false, locale: "en" as const };
const page = (blocks: Block[], mediaKit?: MediaKit): Page => ({ profile: { ...profile, ...(mediaKit ? { mediaKit } : {}) }, blocks });

const video = (id: string, extra: Partial<BlockOf<"video">> = {}): Block => ({ ...base, id, type: "video", title: `Video ${id}`, provider: "youtube", url: `https://www.youtube.com/watch?v=${id}`, poster: picture(`https://i.ytimg.com/vi/${id}/maxresdefault.jpg`), ...extra });
const card = (id: string, extra: Partial<BlockOf<"card">> = {}): Block => ({ ...base, id, type: "card", title: `Card ${id}`, url: "https://buchan.store/products/jacket", image: picture("https://cdn.shopify.com/a.jpg"), ...extra });
const shorts: Block = {
  ...base,
  id: "s",
  type: "shorts",
  title: "Shorts",
  items: [
    { title: "Waterproof?", url: "https://www.youtube.com/shorts/one", poster: picture("https://i.ytimg.com/vi/one/oar2.jpg") },
    { title: "The print when wet", url: "https://www.youtube.com/shorts/two", poster: picture("https://i.ytimg.com/vi/two/oar2.jpg") },
  ],
};
const project = (extra: Partial<BlockOf<"project">> = {}): Block => ({ ...base, id: "p", type: "project", slug: "tidewatch", title: "Tidewatch", summary: "Tides.", cover: picture("sample:cover"), story: { about: "More." }, ...extra });

describe("the work the editor offers (ADR 0095, P7)", () => {
  it("offers what the kit can show, in page order: videos, each short, projects that lead somewhere, cards with a picture", () => {
    const choices = workChoices(
      page([
        video("v"),
        shorts,
        card("c"),
        card("bare", { image: { src: "none:", alt: "" } }),
        card("off", { visible: false }),
        project(),
        project({ id: "nowhere", slug: "nowhere", story: undefined }),
        { ...base, id: "l", type: "link", title: "A link", url: "https://example.com" },
      ]),
      now,
    );
    expect(choices.map((choice) => choice.item.key)).toEqual(["v", "s https://www.youtube.com/shorts/one", "s https://www.youtube.com/shorts/two", "c", "p"]);
    // A short is chosen by its address; the rest by their block.
    expect(choices.map((choice) => choice.ref)).toEqual([{ block: "v" }, { block: "s", item: "https://www.youtube.com/shorts/one" }, { block: "s", item: "https://www.youtube.com/shorts/two" }, { block: "c" }, { block: "p" }]);
    for (const choice of choices) expect(workRefKey(choice.ref)).toBe(choice.item.key);
  });

  it("never offers a short the kit could not store (an address that is not a web address)", () => {
    const local: Block = { ...shorts, items: [{ title: "Here", url: "/mila/clip", poster: picture("sample:p") }] };
    expect(workChoices(page([local]), now)).toEqual([]);
  });

  it("shows the chosen tiles in the kit's order, without a reference whose block is gone or switched off", () => {
    const kit = { work: [{ block: "c" }, { block: "gone" }, { block: "s", item: "https://www.youtube.com/shorts/two" }, { block: "off" }, { block: "v" }] };
    expect(chosenWork(page([video("v"), shorts, card("c"), card("off", { visible: false })], kit), now).map((choice) => choice.item.key)).toEqual(["c", "s https://www.youtube.com/shorts/two", "v"]);
  });

  it("adds a tap at the end, takes it out on a second tap, and stops at eight", () => {
    let chosen = toggleWork([], { block: "a" });
    chosen = toggleWork(chosen, { block: "s", item: "https://www.youtube.com/shorts/one" });
    expect(chosen).toEqual([{ block: "a" }, { block: "s", item: "https://www.youtube.com/shorts/one" }]);
    expect(toggleWork(chosen, { block: "a" })).toEqual([{ block: "s", item: "https://www.youtube.com/shorts/one" }]);
    const full = Array.from({ length: MEDIA_KIT_LIMITS.work }, (_, index) => ({ block: `b${String(index)}` }));
    expect(full).toHaveLength(8);
    expect(toggleWork(full, { block: "ninth" })).toEqual(full);
    expect(toggleWork(full, { block: "b3" })).toHaveLength(7);
  });

  it("moves a tile among the tiles shown, and keeps a switched-off block's place for when it is back", () => {
    const blocks = [video("v"), card("c"), card("off", { visible: false })];
    const stored = [{ block: "v" }, { block: "off" }, { block: "c" }];
    const shown = chosenWork(page(blocks, { work: stored }), now);
    expect(shown.map((choice) => choice.item.key)).toEqual(["v", "c"]);
    expect(moveWork(stored, shown, 0, 1)).toEqual([{ block: "c" }, { block: "off" }, { block: "v" }]);
    expect(moveWork(stored, shown, 1, -1)).toEqual([{ block: "c" }, { block: "off" }, { block: "v" }]);
    // Past either end nothing moves.
    expect(moveWork(stored, shown, 1, 1)).toEqual(stored);
  });

  it("keeps a switched-off block's reference when the choice is saved again, and drops one whose block is gone", () => {
    const p = page([video("v"), card("c"), card("off", { visible: false })], { work: [{ block: "v" }, { block: "off" }, { block: "gone" }] });
    expect(savedWork(p, [{ block: "c" }, { block: "v" }], now)).toEqual([{ block: "c" }, { block: "v" }, { block: "off" }]);
    const full = Array.from({ length: 8 }, (_, index) => ({ block: `b${String(index)}` }));
    expect(savedWork(p, full, now)).toEqual(full);
  });
});

describe("what “Take from my page” adds (ADR 0095, P7)", () => {
  let n = 0;
  const id = () => `id-${String(n++)}`;

  it("takes the page's partners once each, with what they did, never a confidential client, and gives each an id", () => {
    const brands: Block = { ...base, id: "b", type: "brands", title: "Worked with", columns: 2, items: [{ name: "Joost Klein", role: "Custom shoes" }, { name: "KBC" }] };
    const named = project({ client: "kbc", year: { from: 2026 } });
    const secret = project({ id: "q", slug: "secret", client: "Hidden Co", confidential: true });
    const own = project({ id: "r", slug: "rain", title: "Rain test", client: "America Today", year: { from: 2025 } });
    n = 0;
    const taken = seedCollabs(page([brands, named, secret, own], { collabs: [{ id: "x", brand: "joost klein" }] }), id, now);
    expect(taken).toEqual([
      { id: "id-0", brand: "KBC" },
      { id: "id-1", brand: "America Today", work: "Rain test", year: 2025 },
    ]);
  });

  it("takes the page's profiles as accounts without a number", () => {
    const socials: Block = { ...base, id: "s", type: "socials", items: [{ platform: "instagram", url: "https://www.instagram.com/mila.aurel/" }, { platform: "website", url: "https://mila.example" }] };
    n = 0;
    expect(seedReach(page([socials]), id, now)).toEqual([{ id: "id-0", platform: "instagram", handle: "@mila.aurel", url: "https://www.instagram.com/mila.aurel/", metric: "followers" }]);
  });
});
