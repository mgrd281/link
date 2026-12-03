import type { Block, Page } from "@linkyo/blocks";
import type { CreatorThemeConfig } from "@linkyo/tokens/creator";
import { describe, expect, it } from "vitest";

import type { Release } from "@/features/account/types";

import { diffCount, releaseDiff, type ReleaseDiff } from "./diff";
import { hasUnpublished, releaseCopy } from "./release";

type Profile = Page["profile"];

const theme: CreatorThemeConfig = { template: "nocturne" };
const link = (id: string, extra: Partial<Block> = {}): Block =>
  ({ id, type: "link", title: `Link ${id}`, url: `https://example.com/${id}`, visible: true, highlight: false, ...extra }) as Block;
const live = (id: string, extra: Record<string, unknown> = {}): Block => ({
  id,
  type: "live",
  platform: "twitch",
  channel: "lio",
  url: "https://twitch.tv/lio",
  isLive: false,
  title: "Freitag live",
  visible: true,
  highlight: false,
  ...extra,
});

const profile: Profile = {
  username: "lio-vance",
  displayName: "Lio Vance",
  bio: "DJ und Produzent aus Berlin.",
  avatar: { src: "none:", alt: "" },
  verified: false,
  locale: "de",
  visibility: { search: false },
};

const page = (blocks: Block[], patch: Partial<Profile> = {}): Page => ({ profile: { ...profile, ...patch }, blocks });
const release = (published: Page, look: CreatorThemeConfig = theme): Release => ({ page: releaseCopy(published), theme: look, publishedAt: "2026-12-02T10:00:00.000Z" });
const NOTHING: ReleaseDiff = { added: 0, removed: 0, changed: 0, moved: false, profile: false, theme: false };

describe("releaseDiff", () => {
  const blocks = [link("a"), link("b"), live("l"), link("c")];
  const published = release(page(blocks));

  it("is nothing right after switching on", () => {
    expect(releaseDiff(published, page(blocks), theme)).toEqual(NOTHING);
    expect(diffCount(releaseDiff(published, page(blocks), theme))).toBe(0);
  });

  it("counts blocks added, removed and changed", () => {
    const working = page([link("a", { title: "Neu" }), live("l"), link("c"), link("x"), link("y")]);
    expect(releaseDiff(published, working, theme)).toEqual({ ...NOTHING, added: 2, removed: 1, changed: 1 });
  });

  it("says the order changed only when the blocks on both sides are in another order", () => {
    expect(releaseDiff(published, page([link("b"), link("a"), live("l"), link("c")]), theme)).toEqual({ ...NOTHING, moved: true });
    // A block added at the top or one removed moves the others, but not their order.
    expect(releaseDiff(published, page([link("x"), link("a"), live("l"), link("c")]), theme)).toEqual({ ...NOTHING, added: 1, removed: 1 });
  });

  it("says when the profile or the design changed", () => {
    expect(releaseDiff(published, page(blocks, { bio: "Neu." }), theme)).toEqual({ ...NOTHING, profile: true });
    expect(releaseDiff(published, page(blocks), { template: "daylight" })).toEqual({ ...NOTHING, theme: true });
  });

  it("ignores the live fields: live settings, server keys and a live block's status", () => {
    const working = page([link("a"), link("b"), live("l", { isLive: true, viewers: 80 }), link("c")], {
      visibility: { paused: true },
      mediaKit: { on: true },
      username: "neu",
      verified: true,
    });
    expect(releaseDiff(published, working, theme)).toEqual(NOTHING);
  });

  it("counts a live block's title and next date as content", () => {
    expect(releaseDiff(published, page([link("a"), link("b"), live("l", { title: "Neu" }), link("c")]), theme)).toEqual({ ...NOTHING, changed: 1 });
  });

  it("is zero for a working copy that only hides published blocks (the hide is already applied)", () => {
    const working = page([link("a", { visible: false }), link("b"), live("l", { visible: false }), link("c")]);
    expect(releaseDiff(published, working, theme)).toEqual(NOTHING);
    expect(diffCount(releaseDiff(published, working, theme))).toBe(0);
  });

  it("counts only blocks visitors see: one switched off is not added, removed, changed or moved", () => {
    const withHidden = release(page([link("a"), link("h", { visible: false }), link("b")]));
    // A new block, switched off: visitors will not see it.
    expect(releaseDiff(withHidden, page([link("a"), link("h", { visible: false }), link("b"), link("x", { visible: false })]), theme)).toEqual(NOTHING);
    // The hidden block removed, edited or moved.
    expect(releaseDiff(withHidden, page([link("a"), link("b")]), theme)).toEqual(NOTHING);
    expect(releaseDiff(withHidden, page([link("a"), link("h", { visible: false, title: "Neu" }), link("b")]), theme)).toEqual(NOTHING);
    expect(releaseDiff(withHidden, page([link("h", { visible: false }), link("a"), link("b")]), theme)).toEqual(NOTHING);
    // A published block switched off in the working copy (hidden already) and edited there.
    expect(releaseDiff(published, page([link("a", { visible: false, title: "Neu" }), link("b"), live("l"), link("c")]), theme)).toEqual(NOTHING);
    // The same new block switched on is one visitors will see.
    expect(releaseDiff(withHidden, page([link("a"), link("h", { visible: false }), link("b"), link("x")]), theme)).toEqual({ ...NOTHING, added: 1 });
    // And a visible block removed still counts.
    expect(releaseDiff(withHidden, page([link("h", { visible: false }), link("b")]), theme)).toEqual({ ...NOTHING, removed: 1 });
  });

  it("counts an unhide as a change (showing a block the release hides waits for a publish)", () => {
    const hidden = release(page([link("a", { visible: false }), link("b")]));
    expect(releaseDiff(hidden, page([link("a"), link("b")]), theme)).toEqual({ ...NOTHING, changed: 1 });
  });

  it("counts a change of Arabic text", () => {
    const arabic = release(page([link("a", { title: "احجز موعدًا" })], { locale: "ar" }));
    expect(releaseDiff(arabic, page([link("a", { title: "احجز موعدًا" })], { locale: "ar" }), theme)).toEqual(NOTHING);
    expect(releaseDiff(arabic, page([link("a", { title: "احجز موعدا" })], { locale: "ar" }), theme)).toEqual({ ...NOTHING, changed: 1 });
  });
});

describe("diffCount", () => {
  it("counts each block once and the order, profile and design once each", () => {
    expect(diffCount(NOTHING)).toBe(0);
    expect(diffCount({ added: 2, removed: 1, changed: 3, moved: true, profile: true, theme: true })).toBe(9);
    expect(diffCount({ ...NOTHING, moved: true })).toBe(1);
  });

  it("is above zero exactly when there is something to publish (hasUnpublished)", () => {
    const blocks = [link("a"), link("b", { visible: false }), live("l")];
    const published = release(page(blocks));
    const cases: [Page, CreatorThemeConfig][] = [
      [page(blocks), theme],
      [page([link("a", { visible: false }), link("b", { visible: false }), live("l")]), theme],
      [page([link("a"), link("b"), live("l")]), theme],
      [page([link("a"), link("b", { visible: false }), live("l", { isLive: true })], { verified: true }), theme],
      [page([live("l"), link("a"), link("b", { visible: false })]), theme],
      [page([...blocks, link("c")]), theme],
      [page([link("a")]), theme],
      [page(blocks, { displayName: "Lio V." }), theme],
      [page(blocks), { template: "daylight" }],
      // Changes only in blocks that are switched off: nothing to publish.
      [page([...blocks, link("c", { visible: false })]), theme],
      [page([link("a"), link("b", { visible: false, title: "Neu" }), live("l")]), theme],
      [page([link("b", { visible: false }), link("a"), live("l")]), theme],
      [page([link("a", { visible: false, title: "Neu" }), link("b", { visible: false }), live("l")]), theme],
      [page([link("a"), live("l")]), theme],
      // A hidden block switched on, also together with a move.
      [page([link("b"), link("a"), live("l")]), theme],
    ];
    for (const [working, look] of cases) {
      expect(diffCount(releaseDiff(published, working, look)) > 0, JSON.stringify(working.blocks)).toBe(hasUnpublished({ page: working, theme: look, release: published }));
    }
  });
});
