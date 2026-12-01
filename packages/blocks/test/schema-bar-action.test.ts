import { describe, expect, it } from "vitest";

import { barLink, primaryAction } from "../src/project";
import { BAR_ACTION_MAX, BAR_LABEL_MAX } from "../src/rules";
import { blockSchema, isBlockActive, pageSchema, profileSchema, type Block, type BlockOf } from "../src/schema";

const NOW = new Date("2026-12-01T12:00:00Z");
const avatar = { src: "/a.jpg", alt: "" };
const profile = { username: "elijahbuchan", displayName: "Elijah Buchan", bio: "", avatar, locale: "en" as const };
const base = { visible: true, highlight: false } as const;
const link = (id: string, extra: Partial<BlockOf<"link">> = {}): BlockOf<"link"> => ({ ...base, id, type: "link", title: `Shop ${id}`, url: `https://example.com/${id}`, ...extra });
const contact: BlockOf<"contact"> = { ...base, id: "contact", type: "contact", title: "A project in mind?", primary: { label: "Book a call", url: "mailto:hi@example.com" } };

const barLabel = (value: unknown) => {
  const parsed = blockSchema.safeParse({ ...link("shop"), barLabel: value });
  return parsed.success && parsed.data.type === "link" ? { ok: true as const, barLabel: parsed.data.barLabel } : { ok: false as const };
};
const barAction = (value: unknown) => profileSchema.parse({ ...profile, barAction: value }).barAction;

/** ADR 0094 (audit item 21): the profile names the link its compact bar offers; the link may give its own short words. */
describe("the bar's action on the profile", () => {
  it("is optional: every profile saved before stays valid and names none", () => {
    expect(profileSchema.parse(profile).barAction).toBeUndefined();
    expect(pageSchema.parse({ profile, blocks: [link("shop")] }).profile.barAction).toBeUndefined();
  });

  it("is a block id, stored trimmed, at most 100 characters", () => {
    expect(BAR_ACTION_MAX).toBe(100);
    expect(barAction("shop")).toBe("shop");
    expect(barAction(" shop ")).toBe("shop");
    expect(barAction("a".repeat(100))).toBe("a".repeat(100));
  });

  it("drops a value that does not parse on its own, so the page still shows", () => {
    for (const value of ["", "   ", "a".repeat(101), 7, null, { id: "shop" }]) expect(barAction(value), JSON.stringify(value)).toBeUndefined();
    // The page around it is untouched.
    expect(pageSchema.safeParse({ profile: { ...profile, barAction: 42 }, blocks: [link("shop")] }).success).toBe(true);
  });
});

describe("a link's own words for the bar", () => {
  it("are optional: every link saved before stays valid and has none", () => {
    expect(barLabel(undefined)).toEqual({ ok: true, barLabel: undefined });
  });

  it("are stored trimmed, 1 to 16 characters, in any script", () => {
    expect(BAR_LABEL_MAX).toBe(16);
    expect(barLabel("Shop")).toEqual({ ok: true, barLabel: "Shop" });
    expect(barLabel("  تسوّق ")).toEqual({ ok: true, barLabel: "تسوّق" });
    expect(barLabel("Termin buchen")).toEqual({ ok: true, barLabel: "Termin buchen" });
    expect(barLabel("x".repeat(16))).toEqual({ ok: true, barLabel: "x".repeat(16) });
  });

  it("are dropped on their own when they do not parse, and the link stays", () => {
    for (const value of ["", "   ", "x".repeat(17), 3]) expect(barLabel(value), JSON.stringify(value)).toEqual({ ok: true, barLabel: undefined });
  });
});

describe("the link the bar offers", () => {
  const blocks: Block[] = [link("club"), link("shop", { highlight: true, barLabel: "Shop" }), contact];

  it("is the active link the profile names, and nothing when it names none", () => {
    expect(barLink(blocks, "shop", NOW)?.id).toBe("shop");
    expect(barLink(blocks, "club", NOW)?.id).toBe("club");
    expect(barLink(blocks, undefined, NOW)).toBeNull();
    expect(barLink(blocks, "gone", NOW)).toBeNull();
    expect(barLink([], "shop", NOW)).toBeNull();
  });

  it("is never guessed: a highlighted link is not promoted, and the contact action stays the page's primary action", () => {
    expect(barLink([link("shop", { highlight: true })], undefined, NOW)).toBeNull();
    expect(primaryAction([link("shop", { highlight: true })], NOW)).toBeNull();
    expect(primaryAction(blocks, NOW)?.label).toBe("Book a call");
  });

  it("names a link only: another kind of block with that id gives nothing", () => {
    expect(barLink(blocks, "contact", NOW)).toBeNull();
    expect(barLink([{ ...base, id: "title", type: "header", title: "Shop" }], "title", NOW)).toBeNull();
  });

  it("follows the link's visibility and schedule, as isBlockActive does", () => {
    const cases = [
      link("shop", { visible: false }),
      link("shop", { schedule: { from: "2026-12-02T00:00:00Z" } }),
      link("shop", { schedule: { until: "2026-11-30T00:00:00Z" } }),
      link("shop", { schedule: { from: "2026-11-01T00:00:00Z", until: "2026-12-31T00:00:00Z" } }),
      link("shop"),
    ];
    for (const block of cases) expect(barLink([block], "shop", NOW) !== null, JSON.stringify(block.schedule ?? block.visible)).toBe(isBlockActive(block, NOW));
  });

  it("is never a link marked as advertising (the bar has no room for its label)", () => {
    expect(barLink([link("shop", { affiliate: true })], "shop", NOW)).toBeNull();
    expect(barLink([link("shop", { affiliate: false })], "shop", NOW)?.id).toBe("shop");
  });
});
