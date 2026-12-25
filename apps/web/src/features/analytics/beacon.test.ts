import { readFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import { beaconScript } from "./beacon-script";

// The counter is what visitors' browsers run. It is run here against a fake browser, and its text
// is held to the privacy rules, so a later change cannot quietly add a cookie, storage, a
// fingerprint or another host.

const WEB = path.resolve(import.meta.dirname, "../../..");

interface Element {
  closest: (selector: string) => Element | null;
  getAttribute: (name: string) => string | null;
}

/**
 * An element of a fake page: its tag, its attributes and its parent. `closest` walks up as a browser's
 * does, for the selectors the counter writes: tag names, attribute tests (`[href]`, `[role=button]`) and
 * `:not(…)` of attribute tests, in a list.
 */
function node(tag: string, attributes: Record<string, string> = {}, parent: Element | null = null): Element {
  const matches = (selector: string) =>
    selector.split(",").some((part) => {
      const parsed = /^([a-z]*)((?:\[[^\]]+\])*)((?::not\(\[[^\]]+\]\))*)$/.exec(part.trim());
      if (!parsed) throw new Error(`the fake page cannot match "${part}"`);
      const [, name = "", tests = "", nots = ""] = parsed;
      const has = (test: string) => {
        const [attribute = "", value] = test.slice(1, -1).split("=");
        return value === undefined ? Object.hasOwn(attributes, attribute) : attributes[attribute] === value;
      };
      const each = (list: string) => [...list.matchAll(/\[[^\]]+\]/g)].map(([test]) => test);
      return (name === "" || name === tag) && each(tests).every(has) && !each(nots).some(has);
    });
  const element: Element = {
    closest: (selector) => (matches(selector) ? element : (parent?.closest(selector) ?? null)),
    getAttribute: (name) => attributes[name] ?? null,
  };
  return element;
}

/**
 * Where a click lands: the glyph inside a control (a button unless `tag` and `attributes` say otherwise)
 * or a line of text, inside a block (`data-block`) or not.
 */
function element({ control, block, tag = "button", attributes = { type: "button" } }: { control: boolean; block?: string; tag?: string; attributes?: Record<string, string> }): Element {
  const holder = node("div", block ? { "data-block": block } : {});
  return control ? node("svg", {}, node(tag, attributes, holder)) : node("span", {}, holder);
}

interface Browser {
  sent: Record<string, string>[];
  fetched: number;
  fire: (type: string, event?: object) => void;
  document: { visibilityState: string; prerendering?: boolean };
}

/** Runs the script for page "mila" in a fake browser and answers what it sent. */
function run({ gpc = false, dnt = null as string | null, visibility = "visible", prerendering = false, referrer = "", search = "", host = "linkyo.app", paused = false, uncounted = false } = {}): Browser {
  const listeners = new Map<string, ((event: object) => void)[]>();
  const sent: Record<string, string>[] = [];
  const browser: Browser = {
    sent,
    fetched: 0,
    fire: (type, event = {}) => {
      for (const listener of listeners.get(type) ?? []) listener({ type, ...event });
    },
    document: { visibilityState: visibility, prerendering },
  };
  const navigator = {
    globalPrivacyControl: gpc,
    doNotTrack: dnt,
    // sendBeacon always sends the site's cookies (a signed-in owner's session): the counter must not use it.
    sendBeacon: () => {
      throw new Error("the counter used sendBeacon");
    },
  };
  const document = Object.assign(browser.document, {
    referrer,
    // A paused page's offline page carries data-page-paused, the media kit data-uncounted; a selector list
    // matches when one of its parts does. Nothing else in a page is asked for.
    querySelector: (selector: string) => {
      const parts = selector.split(",").map((part) => part.trim());
      return (paused && parts.includes("[data-page-paused]")) || (uncounted && parts.includes("[data-uncounted]")) ? {} : null;
    },
    addEventListener: (type: string, listener: (event: object) => void) => listeners.set(type, [...(listeners.get(type) ?? []), listener]),
  });
  const fetch = (url: string, init: { body: string; keepalive: boolean; credentials: string }) => {
    expect(url).toBe("/api/collect");
    expect(init.keepalive).toBe(true);
    expect(init.credentials).toBe("omit");
    browser.fetched += 1;
    sent.push(JSON.parse(init.body) as Record<string, string>);
    return Promise.resolve();
  };
  // Runs the very text the page carries, with the fakes in place of the browser's globals.
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- that text is what is under test
  const page = new Function("navigator", "document", "location", "fetch", beaconScript("mila")) as (...globals: unknown[]) => void;
  page(navigator, document, { search, host }, fetch);
  return browser;
}

describe("the counter in the page", () => {
  it("sends one view with the referring host only", () => {
    const browser = run({ referrer: "https://l.instagram.com/some/path?u=secret" });
    expect(browser.sent).toEqual([{ t: "v", r: "l.instagram.com", p: "mila" }]);
    browser.fire("visibilitychange");
    expect(browser.sent).toHaveLength(1);
  });

  it("marks a step inside the page, and only that, as no new source", () => {
    // From the page itself or one of its project pages: same host, the page's own first path segment.
    expect(run({ referrer: "https://linkyo.app/mila" }).sent).toEqual([{ t: "v", r: "linkyo.app", s: "page", p: "mila" }]);
    expect(run({ referrer: "https://linkyo.app/mila/hafenlicht?x=1" }).sent).toEqual([{ t: "v", r: "linkyo.app", s: "page", p: "mila" }]);
    // From the page's media kit (ADR 0095): a brand that reads the kit, then the page, is one visit.
    expect(run({ referrer: "https://linkyo.app/mila/media-kit" }).sent).toEqual([{ t: "v", r: "linkyo.app", s: "page", p: "mila" }]);
    // From the page in another of its languages (ADR 0124): "/en/mila", "/ar/mila/hafenlicht".
    expect(run({ referrer: "https://linkyo.app/en/mila" }).sent).toEqual([{ t: "v", r: "linkyo.app", s: "page", p: "mila" }]);
    expect(run({ referrer: "https://linkyo.app/ar/mila/hafenlicht" }).sent).toEqual([{ t: "v", r: "linkyo.app", s: "page", p: "mila" }]);
    // Another creator's page, the dashboard, a page whose name starts the same: a source of its own.
    for (const referrer of ["https://linkyo.app/other-creator", "https://linkyo.app/app/home", "https://linkyo.app/milan", "https://example.com/mila", "https://linkyo.app/de/p/mila", "https://linkyo.app/fr/mila"])
      expect(run({ referrer }).sent[0]?.s, referrer).toBeUndefined();
  });

  it("marks a QR code", () => {
    expect(run({ search: "?src=qr" }).sent).toEqual([{ t: "v", r: "", s: "qr", p: "mila" }]);
  });

  it("waits until a background tab or a prerendered page is really seen", () => {
    const hidden = run({ visibility: "hidden" });
    expect(hidden.sent).toEqual([]);
    hidden.document.visibilityState = "visible";
    hidden.fire("visibilitychange");
    expect(hidden.sent).toHaveLength(1);

    const prerendered = run({ prerendering: true });
    expect(prerendered.sent).toEqual([]);
    prerendered.document.prerendering = false;
    prerendered.fire("prerenderingchange");
    expect(prerendered.sent).toHaveLength(1);
  });

  it("sends nothing at all when the browser asks not to be tracked", () => {
    for (const browser of [run({ gpc: true }), run({ dnt: "1" })]) {
      browser.fire("click", { target: element({ control: true, block: "shop" }) });
      expect(browser.sent).toEqual([]);
    }
  });

  it("counts nothing on a page its owner paused", () => {
    const browser = run({ paused: true, referrer: "https://l.instagram.com/" });
    browser.fire("visibilitychange");
    browser.fire("click", { target: element({ control: true, block: "shop" }) });
    expect(browser.sent).toEqual([]);
    expect(browser.fetched).toBe(0);
  });

  it("counts nothing on a page that is not counted: the media kit (ADR 0095)", () => {
    const browser = run({ uncounted: true, referrer: "https://l.instagram.com/" });
    browser.fire("visibilitychange");
    browser.fire("prerenderingchange");
    browser.fire("click", { target: element({ control: true, block: "shop" }) });
    expect(browser.sent).toEqual([]);
    expect(browser.fetched).toBe(0);
  });

  it("counts a tap on a link or button inside a block, once per double tap", () => {
    const browser = run();
    browser.fire("click", { target: element({ control: true, block: "shop" }) });
    browser.fire("click", { target: element({ control: true, block: "shop" }) });
    browser.fire("click", { target: element({ control: true, block: "tour" }) });
    browser.fire("auxclick", { target: element({ control: true, block: "press" }), button: 1 });
    browser.fire("auxclick", { target: element({ control: true, block: "press" }), button: 2 });
    expect(browser.sent.slice(1)).toEqual([
      { t: "c", b: "shop", p: "mila" },
      { t: "c", b: "tour", p: "mila" },
      { t: "c", b: "press", p: "mila" },
    ]);
  });

  it("counts no switch between a date list's month tabs (ADR 0096), and every link and button beside them as before", () => {
    const browser = run();
    // A month tab only changes which dates show; neither does the summary that opens a long list.
    browser.fire("click", { target: element({ control: true, block: "tour", attributes: { type: "button", role: "tab", "aria-selected": "false" } }) });
    browser.fire("click", { target: element({ control: true, block: "tour", tag: "summary", attributes: {} }) });
    expect(browser.sent.slice(1)).toEqual([]);
    browser.fire("click", { target: element({ control: true, block: "tour", tag: "a", attributes: { href: "https://tickets.example.com/berlin" } }) });
    browser.fire("click", { target: element({ control: true, block: "shop" }) });
    browser.fire("click", { target: element({ control: true, block: "press", tag: "div", attributes: { role: "button" } }) });
    expect(browser.sent.slice(1)).toEqual([
      { t: "c", b: "tour", p: "mila" },
      { t: "c", b: "shop", p: "mila" },
      { t: "c", b: "press", p: "mila" },
    ]);
  });

  it("ignores clicks on text and outside blocks", () => {
    const browser = run();
    browser.fire("click", { target: element({ control: false, block: "about" }) });
    browser.fire("click", { target: element({ control: true }) });
    browser.fire("click", { target: null });
    expect(browser.sent).toHaveLength(1);
  });

  it("sends with a keepalive request without credentials, never with sendBeacon (which sends cookies)", () => {
    const browser = run();
    browser.fire("click", { target: element({ control: true, block: "shop" }) });
    expect(browser.fetched).toBe(2);
    expect(browser.sent).toEqual([
      { t: "v", r: "", p: "mila" },
      { t: "c", b: "shop", p: "mila" },
    ]);
    expect(beaconScript("mila")).not.toContain("sendBeacon");
  });
});

describe("the counter's text", () => {
  const script = beaconScript("mila");

  it("reads and writes nothing on the device and reads no fingerprint", () => {
    for (const banned of ["cookie", "localStorage", "sessionStorage", "indexedDB", "caches", "canvas", "userAgent", "screen", "devicePixelRatio", "plugins", "hardwareConcurrency", "deviceMemory", "language", "timeZone", "getBattery", "webgl"])
      expect(script, banned).not.toContain(banned);
  });

  it("talks only to its own origin, at /api/collect", () => {
    const addresses = [...script.matchAll(/"(\/[^"]*|https?:[^"]*)"/g)].map((match) => match[1]);
    expect(new Set(addresses)).toEqual(new Set(["/api/collect"]));
    expect(script).not.toMatch(/https?:\/\//);
  });

  it("stays tiny: under 1 KB gzip, so the page's two copies (the element and the RSC payload) stay under 2 KB", () => {
    expect(gzipSync(script).length).toBeLessThan(1024);
  });

  it("cannot be broken out of by a page name", () => {
    expect(beaconScript("</script><script>alert(1)</script>")).not.toContain("</script>");
  });

  it("is written into creator pages only while the server switch is on", () => {
    const layout = readFileSync(path.join(WEB, "src/app/u/[username]/layout.tsx"), "utf8");
    // The page's name, whatever language it is shown in (ADR 0124): one page, one count.
    expect(layout).toMatch(/const counter = view && analyticsEnabled\(\) \? <script data-beacon dangerouslySetInnerHTML=\{\{ __html: beaconScript\(view\.username\) \}\} \/> : null;/);
    expect(layout.match(/beaconScript\(/g)).toHaveLength(1);
  });
});
