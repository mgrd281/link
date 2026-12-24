import type { Page } from "@linkyo/blocks";
import { describe, expect, it } from "vitest";

import { createSaver, type Changes, type Saving, type Sent, type Stored } from "./saver";

/*
 * The queue between the editor and the database: one request at a time for each page, nothing lost, nothing sent over a
 * colleague's version.
 */
const pages = (bio: string) => ({ de: { profile: { username: "mira", displayName: "Mira", bio, avatar: { src: "none:", alt: "" }, verified: false, locale: "de" }, blocks: [] } satisfies Page });
const stored = (version: number, status: Stored["status"] = "draft"): Sent => ({ ok: true, stored: { version, status, updatedAt: "2026-12-24T10:00:00Z" } });
const refused = (why: "failed" | "conflict" | "tooLarge" | "forbidden" | "gone"): Sent => ({ ok: false, why });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function desk() {
  const sent: { slug: string; version: number; changes: Changes; answer: (answer: Sent) => Promise<unknown> }[] = [];
  const states: Record<string, Saving[]> = {};
  const kept: [string, Stored][] = [];
  const saver = createSaver({
    send: (slug, version, changes) =>
      new Promise((resolve) => {
        sent.push({
          slug,
          version,
          changes,
          answer: (answer) => {
            resolve(answer);
            return settle();
          },
        });
      }),
    onState: (slug, state) => (states[slug] ??= []).push(state),
    onStored: (slug, answer) => kept.push([slug, answer]),
  });
  const request = (index: number) => {
    const one = sent[index];
    if (!one) throw new Error(`no request ${String(index)}`);
    return one;
  };
  return { saver, sent, states, kept, request };
}

describe("the queue of a page's saves", () => {
  it("joins what comes while a save is on its way into one next request, later changes over earlier ones", async () => {
    const { saver, sent, states, kept, request } = desk();
    saver.change("mira", 4, { pages: pages("a") });
    saver.change("mira", 4, { pages: pages("ab"), username: "mira-feld" });
    saver.change("mira", 4, { pages: pages("abc") });
    expect(sent).toHaveLength(1);
    expect(request(0)).toMatchObject({ slug: "mira", version: 4, changes: { pages: pages("a") } });
    await request(0).answer(stored(5));
    expect(sent).toHaveLength(2);
    // The answer's version, never the one the screen still knew.
    expect(request(1)).toMatchObject({ version: 5, changes: { pages: pages("abc"), username: "mira-feld" } });
    await request(1).answer(stored(6));
    expect(sent).toHaveLength(2);
    expect(kept.map(([, answer]) => answer.version)).toEqual([5, 6]);
    expect(states.mira).toEqual(["saving", "saved"]);
    expect(saver.waiting()).toBe(false);
  });

  it("starts a new queue from the version it is given: the badge's, for example", async () => {
    const { saver, request } = desk();
    saver.change("mira", 4, { name: { de: "Mira" } });
    await request(0).answer(stored(5));
    saver.change("mira", 6, { name: { de: "Mira Feld" } });
    expect(request(1).version).toBe(6);
  });

  it("keeps the pages apart", async () => {
    const { saver, sent, states, request } = desk();
    saver.change("mira", 1, { username: "a" });
    saver.change("nova", 9, { username: "b" });
    expect(sent.map(({ slug, version }) => [slug, version])).toEqual([["mira", 1], ["nova", 9]]);
    await request(1).answer(stored(10));
    expect(states).toEqual({ mira: ["saving"], nova: ["saving", "saved"] });
    expect([saver.waiting("mira"), saver.waiting("nova"), saver.waiting()]).toEqual([true, false, true]);
  });

  it("a colleague was faster: nothing more is sent, and nothing of it is forgotten", async () => {
    const { saver, sent, states, request } = desk();
    saver.change("mira", 4, { pages: pages("a") });
    await request(0).answer(refused("conflict"));
    expect(states.mira).toEqual(["saving", "conflict"]);
    saver.change("mira", 4, { pages: pages("ab") });
    saver.retry("mira");
    await settle();
    expect(sent).toHaveLength(1);
    expect(saver.waiting("mira")).toBe(true);
    await expect(saver.settled("mira")).resolves.toBe(false);
    // Only once the page has been read anew does it go on, from the new version.
    saver.drop("mira");
    expect(states.mira).toEqual(["saving", "conflict", "saved"]);
    saver.change("mira", 7, { pages: pages("new") });
    expect(request(1)).toMatchObject({ version: 7, changes: { pages: pages("new") } });
  });

  it("no answer: the change stays and goes out again with the next one, or by hand", async () => {
    const { saver, states, request } = desk();
    saver.change("mira", 4, { pages: pages("a") });
    await request(0).answer(refused("failed"));
    expect(states.mira).toEqual(["saving", "failed"]);
    saver.retry("mira");
    expect(request(1)).toMatchObject({ version: 4, changes: { pages: pages("a") } });
    await request(1).answer(refused("failed"));
    saver.change("mira", 4, { username: "mira-feld" });
    expect(request(2)).toMatchObject({ version: 4, changes: { pages: pages("a"), username: "mira-feld" } });
    await request(2).answer(stored(5));
    expect(states.mira?.at(-1)).toBe("saved");
    expect(saver.waiting()).toBe(false);
  });

  it("too large: what was taken out meanwhile is tried at once, the same page is not", async () => {
    const { saver, sent, states, request } = desk();
    saver.change("mira", 4, { pages: pages("very long") });
    saver.change("mira", 4, { pages: pages("short") });
    await request(0).answer(refused("tooLarge"));
    expect(request(1).changes).toEqual({ pages: pages("short") });
    await request(1).answer(refused("tooLarge"));
    expect(sent).toHaveLength(2);
    expect(states.mira).toEqual(["saving", "tooLarge"]);
    await expect(saver.settled("mira")).resolves.toBe(false);
  });

  it("says when everything is stored, and at once when nothing waits", async () => {
    const { saver, request } = desk();
    await expect(saver.settled("mira")).resolves.toBe(true);
    saver.change("mira", 4, { username: "a" });
    saver.change("mira", 4, { username: "b" });
    let told: boolean | null = null;
    void saver.settled("mira").then((all) => (told = all));
    await request(0).answer(stored(5));
    expect(told).toBeNull();
    await request(1).answer(stored(6));
    expect(told).toBe(true);
    saver.change("mira", 6, { username: "c" });
    const lost = saver.settled("mira");
    await request(2).answer(refused("failed"));
    await expect(lost).resolves.toBe(false);
  });

  it("the answer of a save that was dropped changes nothing", async () => {
    const { saver, sent, states, kept, request } = desk();
    saver.change("mira", 4, { username: "a" });
    saver.change("mira", 4, { username: "b" });
    const waiting = saver.settled("mira");
    saver.drop("mira");
    await expect(waiting).resolves.toBe(false);
    await request(0).answer(stored(5));
    expect(kept).toEqual([]);
    expect(sent).toHaveLength(1);
    expect(states.mira).toEqual(["saving", "saved"]);
    // Nor does it end the queue of what is changed on the page read since.
    saver.change("mira", 8, { username: "c" });
    expect(request(1).version).toBe(8);
  });

  it("goes on from the version an earlier save turned out to be stored in", async () => {
    const { saver, states, request } = desk();
    saver.change("mira", 4, { username: "a" });
    // The answer to the one before was lost: it is stored as version 5, and this one failed.
    await request(0).answer({ ok: false, why: "failed", version: 5 });
    expect(states.mira?.at(-1)).toBe("failed");
    saver.retry("mira");
    expect(request(1)).toMatchObject({ version: 5, changes: { username: "a" } });
  });

  it("a role that may not change the page: nothing more is sent, and nothing is forgotten", async () => {
    const { saver, sent, states, request } = desk();
    saver.change("mira", 4, { username: "a" });
    await request(0).answer(refused("forbidden"));
    saver.change("mira", 4, { username: "b" });
    saver.retry("mira");
    expect(sent).toHaveLength(1);
    expect(states.mira).toEqual(["saving", "forbidden"]);
    expect(saver.waiting("mira")).toBe(true);
  });

  it("a page that is gone has no queue any more", async () => {
    const { saver, request } = desk();
    saver.change("mira", 4, { username: "a" });
    const waiting = saver.settled("mira");
    await request(0).answer(refused("gone"));
    await expect(waiting).resolves.toBe(false);
    expect(saver.waiting()).toBe(false);
  });
});

describe("an action between the saves", () => {
  const told = (fence: { stored: Promise<number | null> }) => {
    const answer: { version: number | null | undefined } = { version: undefined };
    void fence.stored.then((version) => (answer.version = version));
    return answer;
  };

  it("starts at once when everything is stored, in the version of the page", async () => {
    const { saver, sent } = desk();
    await expect(saver.fence("mira", 4).stored).resolves.toBe(4);
    expect(sent).toEqual([]);
    expect(saver.waiting()).toBe(false);
  });

  it("waits for what was changed before it, and sends what comes after only once it is through", async () => {
    const { saver, sent, states, request } = desk();
    saver.change("mira", 4, { username: "a" });
    saver.change("mira", 4, { username: "before" });
    const fence = saver.fence("mira", 4);
    const start = told(fence);
    saver.change("mira", 4, { username: "after" });
    await request(0).answer(stored(5));
    expect(start.version).toBeUndefined();
    expect(request(1).changes).toEqual({ username: "before" });
    await request(1).answer(stored(6));
    expect(start.version).toBe(6);
    await settle();
    expect(sent).toHaveLength(2);
    expect(saver.waiting("mira")).toBe(true);
    let all: boolean | null = null;
    void saver.settled("mira").then((is) => (all = is));
    // The badge raised the version.
    fence.release(7);
    expect(request(2)).toMatchObject({ version: 7, changes: { username: "after" } });
    await request(2).answer(stored(8));
    expect(all).toBe(true);
    expect(states.mira).toEqual(["saving", "saved"]);
    expect(saver.waiting()).toBe(false);
  });

  it("two run one after the other, each with what was changed before its own press", async () => {
    const { saver, request } = desk();
    const ready = saver.fence("mira", 4);
    saver.change("mira", 4, { username: "between" });
    const online = saver.fence("mira", 4);
    const start = told(online);
    saver.change("mira", 4, { username: "after" });
    await expect(ready.stored).resolves.toBe(4);
    await settle();
    expect(start.version).toBeUndefined();
    ready.release(4);
    expect(request(0).changes).toEqual({ username: "between" });
    await request(0).answer(stored(5));
    expect(start.version).toBe(5);
    online.release(5);
    expect(request(1)).toMatchObject({ version: 5, changes: { username: "after" } });
  });

  it("does not start when something is not stored: what was changed since is tried once more with it", async () => {
    const { saver, sent, states, request } = desk();
    saver.change("mira", 4, { pages: pages("a") });
    const first = saver.fence("mira", 4);
    saver.change("mira", 4, { username: "after" });
    await request(0).answer(refused("failed"));
    await expect(first.stored).resolves.toBeNull();
    await expect(saver.fence("mira", 4).stored).resolves.toBeNull();
    expect(sent).toHaveLength(1);
    first.release(4);
    expect(request(1)).toMatchObject({ version: 4, changes: { pages: pages("a"), username: "after" } });
    await request(1).answer(refused("conflict"));
    const late = saver.fence("mira", 4);
    await expect(late.stored).resolves.toBeNull();
    late.release(4);
    expect(sent).toHaveLength(2);
    expect(states.mira?.at(-1)).toBe("conflict");
  });

  it("goes on while the page is read anew: what is changed on it since waits all the same", () => {
    const { saver, sent, request } = desk();
    const fence = saver.fence("mira", 4);
    saver.change("mira", 4, { username: "dropped" });
    saver.drop("mira");
    expect(saver.waiting()).toBe(false);
    saver.change("mira", 9, { username: "new" });
    expect(sent).toHaveLength(0);
    fence.release(9);
    expect(request(0)).toMatchObject({ version: 9, changes: { username: "new" } });
  });

  it("released twice, or after its page is gone, changes nothing", async () => {
    const { saver, sent, request } = desk();
    saver.change("mira", 4, { username: "a" });
    const fence = saver.fence("mira", 4);
    await request(0).answer(refused("gone"));
    await expect(fence.stored).resolves.toBeNull();
    fence.release();
    fence.release(12);
    expect(saver.waiting()).toBe(false);
    expect(sent).toHaveLength(1);
  });
});
