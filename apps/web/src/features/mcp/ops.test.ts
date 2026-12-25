import type { Block, Profile } from "@linkyo/blocks";
import { describe, expect, it } from "vitest";

import { applyOp, applyOps, foldOp, mergeBlock, opBlock, readOps, type McpOp, type PageParts } from "./ops";

/**
 * A suggestion's changes (ADR 0126), as our server folds them into one suggestion and the dashboard applies them to
 * the page as it is when the creator applies: each change on its own, one that no longer fits left out, never half.
 */

const profile: Profile = { username: "mira-hahn", displayName: "Mira Hahn", bio: "Keramik aus Leipzig.", avatar: { src: "no-image", alt: "" }, verified: false, locale: "de" };
const link = (id: string, title = "Shop"): Block => ({ id, type: "link", title, url: "https://mira.example/shop", visible: true, highlight: false });
const contact = (id: string): Block => ({ id, type: "contact", title: "Schreib mir", primary: { label: "E-Mail", url: "mailto:mira@example.com" }, visible: true, highlight: false });
const page = (blocks: Block[] = [link("a"), link("b", "Kurse")]): PageParts => ({ profile, blocks, theme: { template: "atelier" } });

describe("applyOp", () => {
  it("adds a block first, last or next to another, and refuses an id that is taken", () => {
    const block = link("new", "Neu");
    expect(applyOp(page(), { op: "add", block, position: "end" })?.blocks.map((item) => item.id)).toEqual(["a", "b", "new"]);
    expect(applyOp(page(), { op: "add", block, position: "start" })?.blocks.map((item) => item.id)).toEqual(["new", "a", "b"]);
    expect(applyOp(page(), { op: "add", block, position: "after:a" })?.blocks.map((item) => item.id)).toEqual(["a", "new", "b"]);
    expect(applyOp(page(), { op: "add", block, position: "before:a" })?.blocks.map((item) => item.id)).toEqual(["new", "a", "b"]);
    // The anchor is gone by now: the block goes last.
    expect(applyOp(page(), { op: "add", block, position: "after:gone" })?.blocks.map((item) => item.id)).toEqual(["a", "b", "new"]);
    expect(applyOp(page(), { op: "add", block: link("a"), position: "end" })).toBeNull();
  });

  it("changes top-level fields of a block, removes optional ones with null, and marks the block as the assistant's", () => {
    const next = applyOp(page(), { op: "update", id: "a", changes: { title: "Onlineshop", subtitle: "Neue Tassen" } });
    expect(next?.blocks[0]).toMatchObject({ id: "a", type: "link", title: "Onlineshop", subtitle: "Neue Tassen", origin: "ai" });
    const cleared = applyOp(next ?? page(), { op: "update", id: "a", changes: { subtitle: null } });
    expect(cleared?.blocks[0]).not.toHaveProperty("subtitle");
    // A required field cannot go, and the block's identity never changes.
    expect(applyOp(page(), { op: "update", id: "a", changes: { title: null } })).toBeNull();
    expect(applyOp(page(), { op: "update", id: "a", changes: { id: "x", type: "text", title: "Shop 2" } })?.blocks[0]).toMatchObject({ id: "a", type: "link", title: "Shop 2" });
    // The block was removed meanwhile: the change no longer fits.
    expect(applyOp(page(), { op: "update", id: "gone", changes: { title: "X" } })).toBeNull();
    // Too long for the editor's limits.
    expect(applyOp(page(), { op: "update", id: "a", changes: { title: "x".repeat(121) } })).toBeNull();
  });

  it("removes a block that is still there, and orders the blocks named, keeping blocks added since after them", () => {
    expect(applyOp(page(), { op: "remove", id: "a" })?.blocks.map((item) => item.id)).toEqual(["b"]);
    expect(applyOp(page(), { op: "remove", id: "gone" })).toBeNull();
    const later = page([link("a"), link("b"), link("c")]);
    expect(applyOp(later, { op: "order", ids: ["b", "a"] })?.blocks.map((item) => item.id)).toEqual(["b", "a", "c"]);
    expect(applyOp(later, { op: "order", ids: ["gone"] })).toBeNull();
  });

  it("changes profile texts and the photo's description, and records which texts came from an assistant", () => {
    const next = applyOp(page(), { op: "profile", changes: { tagline: "Tassen und Teller", avatarAlt: "Mira an der Töpferscheibe" } });
    expect(next?.profile).toMatchObject({ tagline: "Tassen und Teller", avatar: { src: "no-image", alt: "Mira an der Töpferscheibe" }, aiFields: ["tagline"] });
    expect(next?.profile.displayName).toBe("Mira Hahn");
    expect(applyOp(page(), { op: "profile", changes: { bio: "x".repeat(161) } })).toBeNull();
  });

  it("sets a template with its own colours, or an accent, and keeps the canvas setting", () => {
    const parts: PageParts = { ...page(), theme: { template: "atelier", accent: "#123456", desktop: "canvas" } };
    expect(applyOp(parts, { op: "theme", template: "mono" })?.theme).toEqual({ template: "mono", desktop: "canvas" });
    expect(applyOp(parts, { op: "theme", accent: "#2a9d8f" })?.theme).toMatchObject({ template: "atelier", accent: "#2A9D8F" });
    expect(applyOp(parts, { op: "theme", accent: null })?.theme).not.toHaveProperty("accent");
    expect(applyOp(parts, { op: "theme", template: "no-such-template" })).toBeNull();
  });
});

describe("applyOps", () => {
  it("applies the changes in order and leaves out each one that no longer fits, or breaks the page rules", () => {
    const ops: McpOp[] = [
      { op: "update", id: "gone", changes: { title: "X" } },
      { op: "add", block: contact("c1"), position: "end" },
      { op: "add", block: contact("c2"), position: "end" },
      { op: "remove", id: "b" },
    ];
    const { parts, applied } = applyOps(page(), ops);
    expect(applied).toEqual([false, true, false, true]);
    expect(parts.blocks.map((block) => block.id)).toEqual(["a", "c1"]);
  });
});

describe("foldOp: one suggestion per connection, kept short", () => {
  it("merges changes to a block the suggestion adds into the addition, and drops the addition when it is removed", () => {
    const added: McpOp[] = [{ op: "add", block: link("new", "Neu"), position: "end" }];
    const updated = foldOp(added, { op: "update", id: "new", changes: { title: "Neuer Shop" } });
    expect(updated).toHaveLength(1);
    expect(updated[0]).toMatchObject({ op: "add", block: { id: "new", title: "Neuer Shop" } });
    expect(foldOp(updated, { op: "remove", id: "new" })).toEqual([]);
  });

  it("merges changes to the same block, the profile and the look; a new order replaces the last", () => {
    let ops: McpOp[] = [];
    ops = foldOp(ops, { op: "update", id: "a", changes: { title: "Eins" } });
    ops = foldOp(ops, { op: "update", id: "a", changes: { subtitle: "Zwei" } });
    ops = foldOp(ops, { op: "profile", changes: { bio: "Neu" } });
    ops = foldOp(ops, { op: "profile", changes: { tagline: "Zeile" } });
    ops = foldOp(ops, { op: "order", ids: ["b", "a"] });
    ops = foldOp(ops, { op: "order", ids: ["a", "b"] });
    ops = foldOp(ops, { op: "theme", template: "mono" });
    ops = foldOp(ops, { op: "theme", accent: "#2A9D8F" });
    expect(ops).toEqual([
      { op: "update", id: "a", changes: { title: "Eins", subtitle: "Zwei" } },
      { op: "profile", changes: { bio: "Neu", tagline: "Zeile" } },
      { op: "order", ids: ["a", "b"] },
      { op: "theme", template: "mono", accent: "#2A9D8F" },
    ]);
    // A new template starts over with its own colours.
    expect(foldOp(ops, { op: "theme", template: "atelier" }).at(-1)).toEqual({ op: "theme", template: "atelier" });
  });

  it("removing a page block drops the changes to it and is listed once", () => {
    const ops = foldOp(foldOp([{ op: "update", id: "a", changes: { title: "X" } }], { op: "remove", id: "a" }), { op: "remove", id: "a" });
    expect(ops).toEqual([{ op: "remove", id: "a" }]);
  });
});

describe("readOps", () => {
  it("reads only changes that parse: the dashboard never trusts what was stored", () => {
    const stored = [{ op: "remove", id: "a" }, { op: "explode" }, { op: "theme", accent: "red" }, { op: "add", block: { type: "link" }, position: "end" }, "x"];
    expect(readOps(stored)).toEqual([{ op: "remove", id: "a" }]);
    expect(readOps(null)).toEqual([]);
  });
});

describe("mergeBlock and opBlock", () => {
  it("never lets an assistant set provenance, a feed or locked fields", () => {
    const merged = mergeBlock(link("a"), { origin: "user", isLive: true, title: "Neu" });
    expect(merged).toMatchObject({ id: "a", title: "Neu", origin: "ai" });
    expect(merged).not.toHaveProperty("isLive");
  });

  it("finds the block a change is about", () => {
    const blocks = page().blocks;
    expect(opBlock({ op: "remove", id: "b" }, blocks)?.id).toBe("b");
    expect(opBlock({ op: "add", block: link("n"), position: "end" }, blocks)?.id).toBe("n");
    expect(opBlock({ op: "order", ids: [] }, blocks)).toBeUndefined();
  });
});
