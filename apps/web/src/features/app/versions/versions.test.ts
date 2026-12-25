import type { Block, Page } from "@linkyo/blocks";
import { describe, expect, it } from "vitest";

import { parseDb, STORAGE_KEY, type DemoVersion, type StorageLike } from "@/features/account/local-store";
import { LIVE_BLOCK_FIELDS } from "@/features/publishing/release";

import type { SiteDoc } from "../site-context";

import { demoVersion, parseVersion } from "./read-version";
import { demoVersionRows, keepDemoVersion, restoredDoc, sameAsNow, versionRows, VERSIONS_KEPT, type VersionSite } from "./versions";

type LiveBlock = Extract<Block, { type: "live" }>;
const link = (id: string, title: string): Block => ({ id, type: "link", title, url: `https://example.com/${id}`, visible: true, highlight: false });
const live = (patch: Partial<LiveBlock>): LiveBlock => ({ id: "live", type: "live", platform: "twitch", channel: "lio", url: "https://www.twitch.tv/lio", isLive: false, visible: true, highlight: false, ...patch });
const profile = (patch: Partial<Page["profile"]> = {}): Page["profile"] => ({ username: "mila", displayName: "Mila", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: "de", ...patch });

/** The page as it is now: paused, out of search engines, a kit switched on, the blue check, a live block on air. */
const NOW: SiteDoc = {
  profile: profile({ displayName: "Mila Berg", verified: true, visibility: { paused: true, credit: false }, mediaKit: { on: true } }),
  blocks: [link("a", "Tickets"), live({ isLive: true, viewers: 120 })],
  sizes: {},
  theme: { template: "nocturne", accent: "#00454c" },
};

/** An older version: other texts and look, another address, no check, its own settings, its live block off air. */
const OLD: VersionSite = {
  page: {
    profile: profile({ username: "old-name", displayName: "Mila", bio: "Früher", visibility: { search: false }, mediaKit: { on: false } }),
    blocks: [link("b", "Merch"), live({ isLive: false, title: "Q&A" }), live({ id: "gone", isLive: true, viewers: 9 })],
  },
  theme: { template: "daylight" },
};

describe("restoredDoc: the version's page and look, never what a restore must not change (ADR 0120)", () => {
  const restored = restoredDoc(OLD, NOW);

  it("brings back the texts, blocks and look", () => {
    expect(restored.profile.displayName).toBe("Mila");
    expect(restored.profile.bio).toBe("Früher");
    expect(restored.blocks.map((block) => block.id)).toEqual(["b", "live", "gone"]);
    expect(restored.theme).toEqual({ template: "daylight" });
  });

  it("keeps the address, the blue check, the visibility settings and the media kit of the page now", () => {
    expect(restored.profile.username).toBe("mila");
    expect(restored.profile.verified).toBe(true);
    expect(restored.profile.visibility).toBe(NOW.profile.visibility);
    expect(restored.profile.mediaKit).toBe(NOW.profile.mediaKit);
  });

  it("keeps whether a live block is on air: its status from the block now, and not live for one the page no longer has", () => {
    expect(restored.blocks[1]).toEqual(live({ isLive: true, viewers: 120, title: "Q&A" }));
    expect(restored.blocks[2]).toEqual(live({ id: "gone", isLive: false }));
    // "live" is the one block type with fields visitors always get from the working copy (ADR 0098).
    expect(Object.keys(LIVE_BLOCK_FIELDS)).toEqual(["live"]);
    expect(LIVE_BLOCK_FIELDS.live).toEqual(["isLive", "viewers"]);
  });

  it("drops the settings when the page now has none", () => {
    const bare = restoredDoc(OLD, { ...NOW, profile: profile() });
    expect(bare.profile).not.toHaveProperty("visibility");
    expect(bare.profile).not.toHaveProperty("mediaKit");
  });

  it("knows when restoring would change nothing", () => {
    expect(sameAsNow(OLD, NOW)).toBe(false);
    expect(sameAsNow(OLD, restored)).toBe(true);
    // Key order does not matter (Postgres hands jsonb back in its own).
    const reordered: VersionSite = { page: { blocks: OLD.page.blocks, profile: { ...OLD.page.profile } }, theme: { template: "daylight" } };
    expect(sameAsNow(reordered, restored)).toBe(true);
  });
});

describe("parseVersion: a snapshot checked as an imported file is", () => {
  it("reads { page, theme, legal } and leaves the legal notice out", () => {
    const parsed = parseVersion({ page: OLD.page, theme: { template: "daylight", unknown: "x" }, legal: { name: "Mila" } });
    expect(parsed?.page.blocks).toHaveLength(3);
    expect(parsed?.theme).toEqual({ template: "daylight" });
    expect(parsed).not.toHaveProperty("legal");
  });

  it("answers null for anything that is not a page", () => {
    expect(parseVersion(null)).toBeNull();
    expect(parseVersion({ page: "nope", theme: {} })).toBeNull();
    expect(parseVersion([])).toBeNull();
  });
});

describe("versionRows: the list's rows from site_versions", () => {
  it("dates a version by when its state was saved, an older row by when it was kept", () => {
    expect(
      versionRows([
        { id: 7, created_at: "2026-12-11T10:20:00+00:00", saved_at: "2026-12-11T10:05:00+00:00" },
        { id: 3, created_at: "2026-12-01T08:00:00+00:00", saved_at: null },
      ]),
    ).toEqual([
      { id: 7, at: "2026-12-11T10:05:00+00:00" },
      { id: 3, at: "2026-12-01T08:00:00+00:00" },
    ]);
    expect(versionRows(null)).toEqual([]);
    expect(versionRows([{ id: 1, created_at: "not a date", saved_at: null }])).toEqual([]);
  });
});

/** A browser storage in memory; `limit` makes a longer value throw as a full storage does. */
function memory(limit = Infinity): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem(key, value) {
      if (value.length > limit) throw new DOMException("full", "QuotaExceededError");
      data.set(key, value);
    },
    removeItem: (key) => void data.delete(key),
  };
}

const ID = "acc-1";
const version = (n: number, bio: string): DemoVersion => ({
  id: n,
  createdAt: new Date(n).toISOString(),
  savedAt: new Date(n - 1000).toISOString(),
  snapshot: { page: { profile: profile({ bio }), blocks: [] }, theme: { template: "nocturne" } },
});

function seeded(versions: DemoVersion[], bio = "Jetzt", storage = memory()) {
  const site = { page: { profile: profile({ bio }), blocks: [] }, theme: { template: "nocturne" }, legal: { name: "", address: "", email: "", phone: "" }, onboarded: true, updatedAt: "2026-12-11T10:00:00.000Z" };
  storage.data.set(STORAGE_KEY, JSON.stringify({ version: 1, accounts: [{ id: ID }], sites: { [ID]: site }, session: { accountId: ID, since: "" }, versions: { [ID]: versions, other: [version(5, "Fremd")] } }));
  return storage;
}
const kept = (storage: ReturnType<typeof memory>) => parseDb(storage.data.get(STORAGE_KEY) ?? null).versions?.[ID] ?? [];

describe("the demo's versions, in this browser's storage", () => {
  it("lists the account's own, newest first, dated by when they were saved, and reads one", () => {
    const storage = seeded([version(2000, "Zwei"), version(1000, "Eins")]);
    const raw = storage.data.get(STORAGE_KEY) ?? null;
    expect(demoVersionRows(raw, ID)).toEqual([
      { id: 2000, at: new Date(1000).toISOString() },
      { id: 1000, at: new Date(0).toISOString() },
    ]);
    expect(demoVersion(raw, ID, 1000)?.page.profile.bio).toBe("Eins");
    expect(demoVersion(raw, ID, 5)).toBeNull();
    expect(demoVersionRows(null, ID)).toEqual([]);
  });

  it("keeps the page as it is now before a restore, unless the newest version holds it already", () => {
    const storage = seeded([version(1000, "Eins")]);
    expect(keepDemoVersion(storage, ID, 5000)).toBe(true);
    expect(kept(storage).map((entry) => [entry.id, entry.snapshot.page.profile.bio, entry.savedAt])).toEqual([
      [5000, "Jetzt", "2026-12-11T10:00:00.000Z"],
      [1000, "Eins", new Date(0).toISOString()],
    ]);
    expect(keepDemoVersion(storage, ID, 9000)).toBe(true);
    expect(kept(storage)).toHaveLength(2);
    // Another account's versions stay as they were.
    expect(parseDb(storage.data.get(STORAGE_KEY) ?? null).versions?.other).toHaveLength(1);
  });

  it("gives every version its own id, even in the same millisecond, and keeps the newest 30", () => {
    const storage = seeded(Array.from({ length: VERSIONS_KEPT }, (_, index) => version(9000 - index, `v${String(index)}`)));
    expect(keepDemoVersion(storage, ID, 100)).toBe(true);
    const list = kept(storage);
    expect(list).toHaveLength(VERSIONS_KEPT);
    expect(list[0]?.id).toBe(9001);
    expect(list.at(-1)?.snapshot.page.profile.bio).toBe(`v${String(VERSIONS_KEPT - 2)}`);
  });

  it("lets the oldest give way on a full storage, and fails only when not even the new one fits", () => {
    const versions = Array.from({ length: 8 }, (_, index) => version(9000 - index, `v${String(index)} ${"x".repeat(300)}`));
    const roomy = seeded(versions);
    const limit = (roomy.data.get(STORAGE_KEY) ?? "").length;
    const tight = seeded(versions, "Jetzt", memory(limit));
    expect(keepDemoVersion(tight, ID, 10_000)).toBe(true);
    expect(kept(tight)[0]?.snapshot.page.profile.bio).toBe("Jetzt");
    expect(kept(tight).length).toBeLessThan(9);
    const full = seeded([], "Jetzt", memory(10));
    expect(keepDemoVersion(full, ID)).toBe(false);
    expect(keepDemoVersion(memory(), ID)).toBe(false);
  });
});
