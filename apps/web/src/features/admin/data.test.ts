import { describe, expect, it, vi } from "vitest";

import { browserDraft, codeCopy, codePage } from "./prepared-today.fixtures";
import type { AdminDb, PreparedDraft } from "./types";

vi.mock("react", async (original) => ({ ...(await original<object>()), useMemo: (make: () => unknown) => make() }));
const { madeHere, onlineAsIs, useCreatorRows } = await import("./data");

/** The rows of the list: a page of the team, a draft of this browser, a page of the code, and a copy of one. */
const server: NonNullable<PreparedDraft["server"]> = { version: 1, read: 1, whole: false, changed: true, online: null, invites: [] };
const online = { at: "2026-12-23T09:00:00Z", by: null, username: "mira" };
const invites = [{ id: "i1", at: "2026-12-23T09:00:00Z", by: null }];
const rows = (...drafts: PreparedDraft[]) => {
  const db: AdminDb = { version: 1, members: [], activity: [], drafts: Object.fromEntries(drafts.map((draft) => [draft.slug, draft])) };
  return useCreatorRows(db, { status: "ready", pages: [codePage], taken: ["nizar"] });
};

describe("a row of the list", () => {
  it("of a page of the team is published when it is online exactly as it stands", () => {
    const page = (change: Partial<typeof server>) => ({ ...browserDraft, invites: [], status: "draft" as const, server: { ...server, ...change } });
    expect(rows(page({ online, changed: false }))[0]).toMatchObject({ status: "published", published: undefined });
    expect(rows(page({ online, changed: true }))[0]).toMatchObject({ status: "draft" });
    expect(rows({ ...page({ changed: false }), status: "ready" })[0]).toMatchObject({ status: "ready" });
    expect(rows(page({ invites }))[0]).toMatchObject({ invites: 1 });
  });

  it("of a draft of this browser says what it always said", () => {
    const [draft, copy] = rows(browserDraft, codeCopy);
    expect(draft).toMatchObject({ slug: "mira-k7", status: "ready", invites: 1, published: undefined });
    expect(copy).toMatchObject({ slug: "nizar", status: "draft", invites: 1, published: codePage });
    expect(rows()[0]).toMatchObject({ slug: "nizar", status: "published", invites: 1, draft: undefined });
  });
});

it("what may go to the team was made in this browser", () => {
  expect([browserDraft, codeCopy, { ...browserDraft, server }].map(madeHere)).toEqual([true, false, false]);
  expect([browserDraft, codeCopy].map(onlineAsIs)).toEqual([false, false]);
});
