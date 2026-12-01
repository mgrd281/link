import { describe, expect, it } from "vitest";

import { SECTION_ACTION_LABEL_MAX } from "../src/rules";
import { blockSchema, pageSchema, type BlockOf } from "../src/schema";

const base = { visible: true, highlight: false } as const;
const header = (extra: Partial<BlockOf<"header">> = {}): BlockOf<"header"> => ({ ...base, id: "store", type: "header", title: "Shop", ...extra });
const profile = { username: "elijahbuchan", displayName: "Elijah Buchan", bio: "", avatar: { src: "/a.jpg", alt: "" }, locale: "en" as const };

const parse = (action: unknown) => {
  const parsed = blockSchema.safeParse({ ...header(), action });
  return parsed.success && parsed.data.type === "header" ? { ok: true as const, action: parsed.data.action } : { ok: false as const };
};

/** ADR 0094 (audit item 25): a section's one action, on the header block that opens it. */
describe("a section's action", () => {
  it("is optional: every section title saved before stays valid and has none", () => {
    expect(parse(undefined)).toEqual({ ok: true, action: undefined });
    expect(pageSchema.parse({ profile, blocks: [header()] }).blocks[0]).not.toHaveProperty("action");
  });

  it("is words and an address, the words stored trimmed", () => {
    expect(parse({ label: "All products", url: "https://buchan.store/collections/all" })).toEqual({ ok: true, action: { label: "All products", url: "https://buchan.store/collections/all" } });
    expect(parse({ label: "  قناة YouTube ", url: "https://www.youtube.com/@elijahbuchan" })).toEqual({ ok: true, action: { label: "قناة YouTube", url: "https://www.youtube.com/@elijahbuchan" } });
    // The addresses a link may have: the web, a mail and a call.
    expect(parse({ label: "Write to me", url: "mailto:hi@example.com" }).ok).toBe(true);
    expect(parse({ label: "Call", url: "tel:+491701234567" }).ok).toBe(true);
  });

  it("takes 1 to 40 characters of words", () => {
    expect(SECTION_ACTION_LABEL_MAX).toBe(40);
    expect(parse({ label: "x".repeat(40), url: "https://example.com" }).ok).toBe(true);
    for (const label of ["", "   ", "x".repeat(41)]) expect(parse({ label, url: "https://example.com" }).ok, JSON.stringify(label)).toBe(false);
  });

  it("needs both its words and an address the page can open", () => {
    expect(parse({ label: "All products" }).ok).toBe(false);
    expect(parse({ url: "https://example.com" }).ok).toBe(false);
    for (const url of ["", "buchan.store", "javascript:alert(1)", "ftp://example.com"]) expect(parse({ label: "All products", url }).ok, url).toBe(false);
  });

  it("is one per section: a single action, never a list", () => {
    expect(parse([{ label: "All products", url: "https://example.com" }]).ok).toBe(false);
  });

  it("is kept by the page as it was saved", () => {
    const action = { label: "Alle Produkte", url: "https://buchan.store/collections/all" };
    const block = pageSchema.parse({ profile, blocks: [header({ action })] }).blocks[0];
    expect(block?.type === "header" ? block.action : undefined).toEqual(action);
  });
});
