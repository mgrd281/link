import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { adminStore, exportPrepared, sha256 } from "./store";
import { browserDraft, codeCopy } from "./prepared-today.fixtures";
import type { AdminDb, PreparedDraft } from "./types";

/*
 * The drafts of this browser beside the team's pages (H3.4): a draft whose link a page of the team has moves to a link of
 * its own, and one that lies with the team leaves without a word in the log.
 */
const KEY = "linkyo.admin.v1";
const box = new Map<string, string>();
vi.stubGlobal("window", {
  localStorage: { getItem: (key: string) => box.get(key) ?? null, setItem: (key: string, value: string) => void box.set(key, value) },
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
});
afterAll(() => {
  vi.unstubAllGlobals();
});

const kept = (): AdminDb => JSON.parse(box.get(KEY) ?? "null") as AdminDb;
const keep = (...drafts: PreparedDraft[]) => {
  box.set(KEY, JSON.stringify({ version: 1, members: [], activity: [], drafts: Object.fromEntries(drafts.map((draft) => [draft.slug, draft])) } satisfies AdminDb));
};
beforeEach(() => {
  box.clear();
});

describe("the drafts of this browser beside the team's pages", () => {
  it("a draft made here moves to a link of its own when a page of the team has its link", () => {
    const other = { ...browserDraft, slug: "nova", username: "nova" };
    keep(browserDraft, other);
    adminStore.rekey(["mira-k7", "somebody-else"]);
    const { drafts, activity } = kept();
    const [moved, stayed] = Object.keys(drafts);
    expect(moved).toMatch(/^mira-k7-[a-z0-9]{6}$/);
    expect(stayed).toBe("nova");
    // Nothing else about it changes, not even its time, and the log has no word of it.
    expect(drafts[moved ?? ""]).toEqual({ ...browserDraft, slug: moved });
    expect(drafts.nova).toEqual(other);
    expect(activity).toEqual([]);
  });

  it("a copy of a page of the code keeps the page's link", () => {
    keep(codeCopy);
    const before = box.get(KEY);
    adminStore.rekey(["nizar"]);
    expect(box.get(KEY)).toBe(before);
  });

  it("nothing is written while no link is shared", () => {
    adminStore.rekey(["mira"]);
    expect(box.has(KEY)).toBe(false);
  });

  it("a draft that lies with the team now is gone here, and nobody deleted a page", () => {
    keep(browserDraft, codeCopy);
    adminStore.forget("mira-k7");
    expect(kept()).toMatchObject({ drafts: { nizar: codeCopy }, activity: [] });
    expect(Object.keys(kept().drafts)).toEqual(["nizar"]);
  });
});

describe("the file prepare-page.mjs publishes", () => {
  it("is the one it always was: the draft's own address and badge in every language, the invites as checksums", async () => {
    const file = await exportPrepared({ ...browserDraft, verified: true, username: "mira-feld", pages: { ...browserDraft.pages, ...(codeCopy.pages.de ? { en: codeCopy.pages.de } : {}) } });
    expect(Object.keys(file)).toEqual(["slug", "name", "username", "theme", "pages", "verified", "invite"]);
    expect(file).toEqual({
      slug: "mira-k7",
      name: { de: "Mira Feld" },
      username: "mira-feld",
      theme: { template: "nocturne" },
      pages: {
        de: { ...browserDraft.pages.de, profile: { ...browserDraft.pages.de?.profile, username: "mira-feld", verified: true } },
        en: { ...codeCopy.pages.de, profile: { ...codeCopy.pages.de?.profile, username: "mira-feld", verified: true } },
      },
      verified: true,
      invite: { emailSha256: [await sha256("kontakt@example.com")] },
    });
  });
});
