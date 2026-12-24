import type { Block, Page } from "@linkyo/blocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { releaseCopy } from "@/features/publishing/release";

import type { Release } from "./types";
import { QUIET, VisitorNews, visitorsGet, type SavedPage } from "./visitor-news";

/** The server as the teller meets it: every word it heard, each answered when the test says so. */
function server() {
  const heard: { late: boolean; answer: (answer: { ok: boolean; again?: number }) => void }[] = [];
  const news = new VisitorNews((late) => new Promise((answer) => heard.push({ late, answer })));
  /** Answers the word on its way. */
  const answer = async (what: { ok: boolean; again?: number } = { ok: true }) => {
    heard.at(-1)?.answer(what);
    await vi.advanceTimersByTimeAsync(0);
  };
  return { heard, news, answer };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", { setTimeout: (run: () => void, delay: number) => setTimeout(run, delay), clearTimeout: (timer: number) => clearTimeout(timer) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("telling the server that visitors get something new", () => {
  it("waits for a quiet moment after the last save: typing is one word", async () => {
    const { heard, news } = server();
    for (let save = 0; save < 12; save += 1) {
      news.saved(false);
      await vi.advanceTimersByTimeAsync(900);
    }
    expect(heard).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(QUIET);
    expect(heard.map(({ late }) => late)).toEqual([false]);
  });

  it("a switch does not wait, and takes along what was typed before it", async () => {
    const { heard, news, answer } = server();
    news.saved(false);
    news.saved(true);
    expect(heard).toHaveLength(1);
    await answer();
    await vi.advanceTimersByTimeAsync(10 * QUIET);
    expect(heard).toHaveLength(1);
  });

  it("never two on their way at once; what is saved while one is, goes in another afterwards", async () => {
    const { heard, news, answer } = server();
    news.saved(true);
    news.saved(true);
    news.saved(true);
    expect(heard).toHaveLength(1);
    await answer();
    expect(heard).toHaveLength(2);
    // Typed while the second is on its way: after its own quiet moment.
    news.saved(false);
    await answer();
    expect(heard).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(QUIET);
    expect(heard).toHaveLength(3);
    // A quiet moment that ends while one is still on its way waits for that answer.
    news.saved(false);
    await vi.advanceTimersByTimeAsync(QUIET);
    expect(heard).toHaveLength(3);
    await answer();
    expect(heard).toHaveLength(4);
    await answer();
    await vi.advanceTimersByTimeAsync(10 * QUIET);
    expect(heard).toHaveLength(4);
  });

  it("now(): what waits goes at once, and it ends when the server has answered; nothing waiting, nothing sent", async () => {
    const { heard, news, answer } = server();
    await news.now();
    expect(heard).toHaveLength(0);
    news.saved(false);
    const ended = vi.fn();
    void news.now().then(ended);
    expect(heard).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(ended).not.toHaveBeenCalled();
    await answer();
    expect(ended).toHaveBeenCalledTimes(1);
    // Asked while one is on its way with nothing new: that one is enough.
    news.saved(true);
    void news.now();
    await answer();
    expect(heard).toHaveLength(2);
  });

  it("a word that got lost is said again with the next save, or when somebody asks (the line is back)", async () => {
    const { heard, news, answer } = server();
    news.saved(true);
    await answer({ ok: false });
    await vi.advanceTimersByTimeAsync(60_000);
    // Not by itself: offline, every try would fail.
    expect(heard).toHaveLength(1);
    void news.now();
    expect(heard).toHaveLength(2);
    await answer({ ok: false });
    news.saved(false);
    await vi.advanceTimersByTimeAsync(QUIET);
    expect(heard).toHaveLength(3);
    await answer();
    void news.now();
    expect(heard).toHaveLength(3);
  });

  it("past the server's limit it waits as long as it is told, and the last change still arrives", async () => {
    const { heard, news, answer } = server();
    news.saved(true);
    news.saved(true);
    await answer({ ok: false, again: 20_000 });
    // Saved, switched and asked for meanwhile: the server would refuse those words too.
    await vi.advanceTimersByTimeAsync(15_000);
    news.saved(false);
    news.saved(true);
    await news.now();
    await vi.advanceTimersByTimeAsync(4_000);
    expect(heard).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(heard).toHaveLength(2);
    await answer();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(heard).toHaveLength(2);
    // Past it, everything goes as before.
    news.saved(true);
    expect(heard).toHaveLength(3);
  });

  it("past the server's limit a page that goes away says its word all the same, and another account need not wait", async () => {
    const { heard, news, answer } = server();
    news.saved(true);
    await answer({ ok: false, again: 20_000 });
    news.leave(false);
    expect(heard).toHaveLength(2);
    await answer({ ok: false, again: 10_000 });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(heard).toHaveLength(3);
    await answer({ ok: false, again: 20_000 });
    news.forget();
    news.saved(true);
    expect(heard).toHaveLength(4);
  });

  it("asked for, or saved, while a word hangs that then gets lost (the line was gone and is back): another goes at once", async () => {
    const { heard, news, answer } = server();
    news.saved(true);
    void news.now();
    await answer({ ok: false });
    expect(heard).toHaveLength(2);
    // Once for each time it was asked for: a line that is still gone is not asked again and again.
    await answer({ ok: false });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(heard).toHaveLength(2);
    void news.now();
    news.saved(true);
    await answer({ ok: false });
    expect(heard).toHaveLength(4);
    // Heard: what was asked for meanwhile was said with it.
    void news.now();
    await answer();
    expect(heard).toHaveLength(4);
  });

  it("the page goes away: what waits leaves in the same moment, also beside one on its way", async () => {
    const { heard, news, answer } = server();
    news.leave(false);
    expect(heard).toHaveLength(0);
    news.saved(false);
    news.leave(false);
    expect(heard.map(({ late }) => late)).toEqual([false]);
    await answer();
    news.saved(true);
    news.saved(false);
    news.leave(false);
    expect(heard).toHaveLength(3);
  });

  it("the page goes away with a save that has not landed: said with it, once", async () => {
    const { heard, news, answer } = server();
    news.saved(false);
    news.leave(true);
    // Hidden, then closed.
    news.leave(true);
    expect(heard.map(({ late }) => late)).toEqual([true]);
    await answer();
    await vi.advanceTimersByTimeAsync(10 * QUIET);
    void news.now();
    expect(heard).toHaveLength(1);
    // Hidden again later, with the next save on its way.
    news.leave(true);
    expect(heard).toHaveLength(2);
    // That save's answer comes while the page is still there: never two on their way.
    news.saved(true);
    expect(heard).toHaveLength(2);
    await answer();
    expect(heard.map(({ late }) => late)).toEqual([true, true, false]);
  });

  it("hidden beside a word on its way, then closed: the save is spoken for until its own word is answered", async () => {
    const { heard, news } = server();
    news.saved(true);
    news.leave(true);
    heard[0]?.answer({ ok: true });
    await vi.advanceTimersByTimeAsync(0);
    news.leave(true);
    expect(heard.map(({ late }) => late)).toEqual([false, true]);
  });

  it("back from the back/forward cache with a lost word: it still waits", async () => {
    const { heard, news, answer } = server();
    news.saved(false);
    news.leave(false);
    await answer({ ok: false });
    void news.now();
    expect(heard).toHaveLength(2);
  });

  it("another account in this tab says nothing for the last one, and does not wait for its answer", async () => {
    const { heard, news, answer } = server();
    news.saved(true);
    news.saved(false);
    news.forget();
    void news.now();
    await vi.advanceTimersByTimeAsync(10 * QUIET);
    expect(heard).toHaveLength(1);
    news.saved(true);
    expect(heard).toHaveLength(2);
    news.saved(true);
    // The last account's answer comes late, and it failed: not this one's business, whose own word is still on its way.
    heard[0]?.answer({ ok: false });
    await vi.advanceTimersByTimeAsync(0);
    void news.now();
    expect(heard).toHaveLength(2);
    await answer();
    expect(heard).toHaveLength(3);
    await answer();
    void news.now();
    expect(heard).toHaveLength(3);
  });

  it("another account in this tab has its own quiet moment, and its own word when it leaves", async () => {
    const { heard, news } = server();
    news.saved(false);
    await vi.advanceTimersByTimeAsync(QUIET - 1_000);
    news.forget();
    news.saved(false);
    await vi.advanceTimersByTimeAsync(QUIET - 1);
    expect(heard).toHaveLength(0);
    news.leave(true);
    news.forget();
    news.leave(true);
    expect(heard).toHaveLength(2);
  });
});

const link = (id: string, extra: Partial<Block> = {}): Block => ({ id, type: "link", title: id, url: `https://example.com/${id}`, visible: true, highlight: false, ...extra }) as Block;
const saved = (profile: Partial<Page["profile"]> = {}, blocks: Block[] = [link("a"), link("b")], rest: Partial<SavedPage> = {}): SavedPage => ({
  page: { profile: { username: "mira", displayName: "Mira", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: "de", ...profile }, blocks },
  theme: { template: "nocturne" },
  legal: { name: "", address: "", email: "", phone: "" },
  onboarded: true,
  ...rest,
});
const published = (from: SavedPage): Release => ({ page: releaseCopy(from.page), theme: from.theme, publishedAt: "2026-12-01T10:00:00+00:00" });
/** What a change is to visitors: nothing, a word that may wait, or a switch. */
function toVisitors(before: SavedPage, after: SavedPage, release?: Release): "nothing" | "words" | "switch" {
  const [was, is] = [visitorsGet(before, release), visitorsGet(after, release)];
  return was.all === is.all ? "nothing" : was.switches === is.switches ? "words" : "switch";
}

describe("what of a saved page visitors get", () => {
  const base = saved();

  it("a page published automatically: everything they can see, and nothing they cannot", () => {
    expect(toVisitors(base, saved({ avatar: { src: "https://x.test/a.jpg", alt: "" } }))).toBe("words");
    expect(toVisitors(base, saved({ displayName: "Mira Lind" }))).toBe("words");
    expect(toVisitors(base, saved({}, [link("a", { title: "Neu" }), link("b")]))).toBe("words");
    expect(toVisitors(base, saved({}, undefined, { theme: { template: "daylight" } }))).toBe("words");
    expect(toVisitors(base, saved({}, undefined, { legal: { name: "Mira", address: "", email: "", phone: "" } }))).toBe("words");
    expect(toVisitors(base, saved({}, [link("b"), link("a")]))).toBe("words");
    // Taken away, or put up: at once.
    expect(toVisitors(base, saved({}, [link("a")]))).toBe("switch");
    expect(toVisitors(base, saved({}, [link("a", { visible: false }), link("b")]))).toBe("switch");
    expect(toVisitors(base, saved({}, [link("a"), link("b"), link("c")]))).toBe("switch");
    // Words of a block that is switched off, the kit while it is off, what the server owns, and no change at all.
    expect(toVisitors(saved({}, [link("a", { visible: false })]), saved({}, [link("a", { visible: false, title: "Neu" })]))).toBe("nothing");
    expect(toVisitors(base, saved({ mediaKit: { on: false, intro: "Entwurf" } }))).toBe("nothing");
    expect(toVisitors(base, saved({ username: "mira-lind", verified: true }))).toBe("nothing");
    expect(toVisitors(base, saved())).toBe("nothing");
  });

  it("the pause, the search engines, the code on computers and the kit are switches, the kit's words are words", () => {
    for (const visibility of [{ paused: true }, { search: false }, { desktopQr: false }]) expect(toVisitors(base, saved({ visibility }))).toBe("switch");
    expect(toVisitors(base, saved({ visibility: { title: "Mira" } }))).toBe("words");
    const kit = saved({ mediaKit: { on: true } });
    expect(toVisitors(base, kit)).toBe("switch");
    expect(toVisitors(kit, base)).toBe("switch");
    expect(toVisitors(kit, saved({ mediaKit: { on: true, footerLink: false } }))).toBe("switch");
    expect(toVisitors(kit, saved({ mediaKit: { on: true, footerLink: true } }))).not.toBe("switch");
    expect(toVisitors(kit, saved({ mediaKit: { on: true, intro: "Neu" } }))).toBe("words");
  });

  it("a page that is not online yet shows nothing; going online is a switch", () => {
    const early = saved({}, undefined, { onboarded: false });
    expect(toVisitors(early, saved({ displayName: "Mira Lind" }, [], { onboarded: false }))).toBe("nothing");
    expect(toVisitors(early, base)).toBe("switch");
  });

  it("a page published by hand: only the live settings and what is taken off (ADR 0098)", () => {
    const release = published(base);
    expect(toVisitors(base, saved({ displayName: "Mira Lind", avatar: { src: "https://x.test/a.jpg", alt: "" } }), release)).toBe("nothing");
    expect(toVisitors(base, saved({}, [link("a", { title: "Neu" }), link("b"), link("c")], { theme: { template: "daylight" } }), release)).toBe("nothing");
    // Removed from the working copy: visitors keep it until the next publish.
    expect(toVisitors(base, saved({}, [link("b")]), release)).toBe("nothing");
    expect(toVisitors(base, saved({}, [link("a", { visible: false }), link("b")]), release)).toBe("switch");
    expect(toVisitors(base, saved({ visibility: { paused: true } }), release)).toBe("switch");
    expect(toVisitors(base, saved({ mediaKit: { on: true } }), release)).toBe("switch");
    // The kit and the imprint are live: no publish holds them back.
    expect(toVisitors(saved({ mediaKit: { on: true } }), saved({ mediaKit: { on: true, intro: "Neu" } }), release)).toBe("words");
    expect(toVisitors(base, saved({}, undefined, { legal: { name: "Mira", address: "", email: "", phone: "" } }), release)).toBe("words");
  });
});
