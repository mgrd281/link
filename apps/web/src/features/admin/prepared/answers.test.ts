import type { Page } from "@linkyo/blocks";
import { describe, expect, it } from "vitest";

import { readList, readPrepared } from "./answers";

/** Rows as `prepared_row` of 20261231110000_prepared_pages.sql builds them. */
const page: Page = {
  profile: { username: "mira", displayName: "Mira Feld", bio: "Keramik", avatar: { src: "none:", alt: "" }, verified: false, locale: "de" },
  blocks: [{ id: "a1", type: "link", title: "Werkstatt", url: "https://example.com/", visible: true, highlight: false }],
};
const row = (change: Record<string, unknown> = {}) => ({
  slug: "mira-k7x2p9",
  username: "mira",
  name: { de: "Mira Feld" },
  theme: { template: "nocturne" },
  status: "ready",
  verified: true,
  version: 7,
  changed: true,
  whole: true,
  pages: { de: page },
  createdBy: "mara@example.com",
  updatedAt: "2026-12-24T09:00:00.123+00:00",
  updatedBy: "tom@example.com",
  published: { at: "2026-12-23T09:00:00+00:00", by: "mara@example.com", username: "mira-alt", locales: ["de"] },
  invites: [{ id: "i1", at: "2026-12-22T09:00:00+00:00", by: null }],
  ...change,
});

describe("a page of the team, read", () => {
  it("becomes a draft with what only the database knows beside it", () => {
    expect(readPrepared(row())).toEqual({
      slug: "mira-k7x2p9",
      username: "mira",
      name: { de: "Mira Feld" },
      theme: { template: "nocturne" },
      pages: { de: page },
      invites: [],
      verified: true,
      status: "ready",
      createdBy: "mara@example.com",
      updatedAt: "2026-12-24T09:00:00.123+00:00",
      server: {
        version: 7,
        read: 7,
        whole: true,
        changed: true,
        online: { at: "2026-12-23T09:00:00+00:00", by: "mara@example.com", username: "mira-alt" },
        invites: [{ id: "i1", at: "2026-12-22T09:00:00+00:00", by: null }],
      },
    });
  });

  it("whose maker left the team, and that never was online", () => {
    const read = readPrepared(row({ createdBy: null, published: null, invites: [] }));
    expect(read).toMatchObject({ createdBy: "", server: { online: null, invites: [] } });
  });

  it("is not opened when one block does not read: saving it without the block would delete that for everybody", () => {
    expect(readPrepared(row({ pages: { de: { ...page, blocks: [...page.blocks, { id: "x", type: "hologram" }] } } }))).toBeNull();
    expect(readPrepared(row({ pages: { de: page, ar: { ...page, blocks: [{ id: "a1", type: "link" }] } } }))).toBeNull();
    expect(readPrepared(row({ pages: { de: { ...page, profile: { displayName: "Mira" } } } }))).toBeNull();
    expect(readPrepared(row({ pages: {} }))).toBeNull();
  });

  it("keeps a field it has no name for: a newer version of the app wrote it, and the page is saved as a whole", () => {
    const newer = { profile: { ...page.profile, mood: "calm" }, blocks: [{ ...page.blocks[0], sparkle: { deep: 1 } }], extra: true };
    expect(readPrepared(row({ pages: { de: newer } }))?.pages.de).toEqual(newer);
  });

  it("fills in what an older page does not have yet", () => {
    const { visible: _visible, highlight: _highlight, ...older } = page.blocks[0] as Extract<Page["blocks"][number], { type: "link" }>;
    expect(readPrepared(row({ pages: { de: { ...page, blocks: [older] } } }))?.pages.de).toEqual(page);
  });

  it.each([
    ["no object", null],
    ["another status", row({ status: "published" })],
    ["no version", row({ version: "7" })],
    ["half a version", row({ version: 7.5 })],
    ["no date", row({ updatedAt: "yesterday" })],
    ["no look", row({ theme: null })],
    ["no names", row({ name: "Mira" })],
    ["invites that are none", row({ invites: null })],
    ["an invite without a date", row({ invites: [{ id: "i1" }] })],
    ["online since nobody knows when", row({ published: { by: "mara@example.com" } })],
  ])("%s is no page", (_what, raw) => {
    expect(readPrepared(raw)).toBeNull();
  });
});

describe("the list", () => {
  it("holds rows without blocks, which say so", () => {
    const light = row({ whole: false, pages: { de: { profile: page.profile, blocks: [] } } });
    expect(readList([light])).toMatchObject([{ slug: "mira-k7x2p9", server: { whole: false } }]);
    expect(readList([])).toEqual([]);
  });

  it("still names a page whose profile does not read", () => {
    const [read] = readList([row({ whole: false, pages: { de: { profile: { username: "mira" }, blocks: [] } } })]) ?? [];
    expect(read?.pages.de?.profile).toMatchObject({ displayName: "Mira Feld", username: "mira", locale: "de" });
  });

  it("is not there when it is none, or when a row is not known: no page goes missing without a word", () => {
    for (const raw of [null, {}, [row({ whole: false }), { slug: "nova" }]]) expect(readList(raw)).toBeNull();
  });
});
