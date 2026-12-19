import { describe, expect, it } from "vitest";

import { PAGE_PLAN_JSON_SCHEMA, pagePlanSchema } from "../src/ai-plan";
import { blockSchema, pageSchema } from "../src/schema";

const base = { visible: true, highlight: false } as const;
const picture = { src: "sample:ex-motion-lina", alt: "Video: Lina smiles into the camera", w: 720, h: 900 };
const image = { ...base, id: "film", type: "image" as const, image: picture, url: "https://example.com/book" };
const profile = { username: "lina", displayName: "Lina", bio: "", avatar: { src: "/a.jpg", alt: "" }, locale: "de" as const };

const parsed = (block: unknown) => {
  const result = blockSchema.safeParse(block);
  return result.success ? result.data : null;
};

/** ADR 0024: an image block may carry a moving picture, like the profile's hero clip and a short's own clip (ADR 0094). */
describe("an image block's moving picture", () => {
  it("is optional: every image block saved before stays valid and has none", () => {
    const block = parsed(image);
    expect(block).not.toBeNull();
    expect(block?.type === "image" && "motion" in block).toBe(false);
  });

  it("keeps its clip next to the picture, the link and the description", () => {
    const block = parsed({ ...image, motion: { src: "sample:motion-lina" } });
    expect(block).toEqual({ ...image, motion: { src: "sample:motion-lina" } });
    // Without a link too: a picture that only moves.
    const { url: _url, ...still } = image;
    expect(parsed({ ...still, motion: { src: "sample:motion-lina" } })).toEqual({ ...still, motion: { src: "sample:motion-lina" } });
  });

  it("takes an address of up to 2048 characters, as the profile's and a short's clip do", () => {
    const long = `https://example.com/${"a".repeat(2048 - "https://example.com/".length)}`;
    expect(long).toHaveLength(2048);
    expect(parsed({ ...image, motion: { src: long } })).not.toBeNull();
    expect(parsed({ ...image, motion: { src: `${long}a` } })).toBeNull();
    for (const motion of [{ src: "" }, {}, { src: 1 }, "sample:motion-lina", null]) expect(parsed({ ...image, motion }), JSON.stringify(motion)).toBeNull();
  });

  it("keeps only its address: other keys inside it are dropped, as everywhere in the schema", () => {
    const block = parsed({ ...image, motion: { src: "sample:motion-lina", autoplay: false, sound: true } });
    expect(block?.type === "image" ? block.motion : null).toEqual({ src: "sample:motion-lina" });
  });

  it("is checked on every page write, like a short's own clip", () => {
    const shorts = { ...base, id: "clips", type: "shorts" as const, items: [{ title: "Hot stones", url: "https://example.com/book", poster: picture, motion: { src: "sample:motion-chili-stones" } }] };
    expect(pageSchema.safeParse({ profile, blocks: [{ ...image, motion: { src: "sample:motion-lina" } }, shorts] }).success).toBe(true);
    expect(pageSchema.safeParse({ profile, blocks: [{ ...image, motion: { src: "" } }] }).success).toBe(false);
  });

  it("is never the AI's to set: the plan it answers has no image block and no clip (it gets no media and never publishes)", () => {
    const schema = JSON.stringify(PAGE_PLAN_JSON_SCHEMA);
    expect(schema).not.toContain("motion");
    expect(schema).not.toContain('"image"');
    // A plan block that tries is refused: every plan block is closed (`.strict()`).
    const plan = (block: Record<string, unknown>) =>
      pagePlanSchema.safeParse({
        kind: "business",
        theme: { template: "atelier", accent: "template", pairing: "template", buttonShape: "template", buttonStyle: "template" },
        profile: { displayName: "Lina", tagline: "", bio: "", location: "" },
        blocks: [block],
        notes: [],
      }).success;
    expect(plan({ type: "text", text: "Hi" })).toBe(true);
    expect(plan({ type: "text", text: "Hi", motion: { src: "sample:motion-lina" } })).toBe(false);
    expect(plan({ type: "image", image: { src: "sample:ex-motion-lina", alt: "" }, motion: { src: "sample:motion-lina" } })).toBe(false);
  });
});
