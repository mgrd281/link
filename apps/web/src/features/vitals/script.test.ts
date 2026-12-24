import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { gzipSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import { installPromptInitScript } from "@/lib/install-prompt-script";
import { launchQueueInitScript } from "@/lib/launch-queue-script";
import { navPanelInitScript } from "@/lib/nav-panel-script";
import { themeInitScript } from "@/lib/theme-script";

import { LIMITS } from "./report";
import { vitalsScript } from "./script";

interface Options {
  path?: string;
  own?: 0 | 1;
  /** null: no PerformanceObserver at all. */
  types?: string[] | null;
  gpc?: boolean;
  dnt?: string;
  visibility?: string;
  marks?: string[];
  /** The browser drew the document itself and ran the script afterwards (lib/use-head-script.ts), so the page is there already. */
  drawn?: boolean;
  interactions?: number;
  /** What the browser had measured before the script ran. */
  before?: Record<string, Entry[]>;
}
type Entry = Record<string, unknown>;
const ALL = ["largest-contentful-paint", "event", "first-input", "layout-shift"];

/** The script in a small stand-in for the browser (contract H3, appendix G). */
function browser({ path: pathname = "/de/preise", own = 0, types = ALL, gpc, dnt, visibility = "visible", marks = [], drawn = false, interactions, before = {} }: Options = {}) {
  const observers = new Map<string, (entries: Entry[]) => void>();
  const listeners: Record<string, () => void> = {};
  const pending: Record<string, Entry[]> = {};
  const sent: [string, Record<string, unknown>, Record<string, unknown>][] = [];
  class Observer {
    static supportedEntryTypes = types ?? [];
    type = "";
    constructor(private cb: (list: { getEntries: () => Entry[] }) => void) {}
    /** As a browser does: an event quicker than the threshold (104 ms unless asked) stays unsaid, what was before is told when asked for. */
    observe({ type, buffered, durationThreshold = 104 }: { type: string; buffered?: boolean; durationThreshold?: number }) {
      this.type = type;
      const tell = (entries: Entry[]) => {
        const told = type === "event" ? entries.filter(({ duration }) => (duration as number) >= durationThreshold) : entries;
        if (told.length) this.cb({ getEntries: () => told });
      };
      observers.set(type, tell);
      if (buffered) tell(before[type] ?? []);
    }
    takeRecords() {
      const waiting = pending[this.type] ?? [];
      pending[this.type] = [];
      return waiting;
    }
    disconnect() {
      observers.delete(this.type);
    }
  }
  // In the head of an ordinary document the script runs before there is a page.
  let there = drawn;
  const document = {
    visibilityState: visibility,
    querySelector: (selector: string) => (there && marks.some((mark) => selector.split(",").includes(`[${mark}]`)) ? {} : null),
    addEventListener: (type: string, listener: () => void) => {
      listeners[type] = listener;
    },
  };
  const location = { pathname };
  const context = {
    document,
    navigator: { globalPrivacyControl: gpc, doNotTrack: dnt },
    location,
    performance: { interactionCount: interactions },
    fetch: (url: string, init: Record<string, unknown>) => {
      sent.push([url, JSON.parse(init.body as string) as Record<string, unknown>, init]);
      return Promise.resolve();
    },
    addEventListener: (type: string, listener: () => void) => {
      listeners[type] = listener;
    },
    window: { PerformanceObserver: types === null ? undefined : Observer },
    Object,
    Math,
    JSON,
  };
  vm.runInNewContext(vitalsScript(own), context);
  there = true;
  return {
    sent,
    bodies: () => sent.map(([, body]) => body),
    pending,
    location,
    marks,
    emit: (type: string, ...entries: Entry[]) => observers.get(type)?.(entries),
    loaded: () => listeners.DOMContentLoaded?.(),
    /** A change of visibility that leaves the page in view. */
    show: () => listeners.visibilitychange?.(),
    hide: () => {
      document.visibilityState = "hidden";
      listeners.visibilitychange?.();
    },
    leave: () => listeners.pagehide?.(),
  };
}

const left = (options: Options) => {
  const page = browser(options);
  page.loaded();
  page.emit("largest-contentful-paint", { startTime: 900 });
  page.hide();
  page.leave();
  return page.bodies();
};

describe("the loading-time script", () => {
  it("sends the three values once, rounded, although two events end the page", () => {
    const page = browser();
    page.emit("largest-contentful-paint", { startTime: 800 });
    page.emit("largest-contentful-paint", { startTime: 1234 });
    page.emit("event", { interactionId: 1, duration: 48 }, { interactionId: 1, duration: 112 }, { interactionId: 0, duration: 900 });
    page.emit("layout-shift", { startTime: 100, value: 0.05 }, { startTime: 900, value: 0.03 }, { startTime: 3000, value: 0.06 }, { startTime: 3100, value: 0.5, hadRecentInput: true });
    page.hide();
    page.leave();
    expect(page.bodies()).toEqual([{ t: "w", p: "/preise", l: 1200, i: 100, c: 8 }]);
    const [url, , init] = page.sent[0]!;
    expect(url).toBe("/api/collect");
    expect(init).toMatchObject({ method: "POST", keepalive: true, credentials: "omit", referrerPolicy: "origin" });
    expect(Object.keys(init).sort()).toEqual(["body", "credentials", "keepalive", "method", "referrerPolicy"]);
  });

  it("names the kind of page, never the page", () => {
    expect(left({ path: "/de" })[0]).toMatchObject({ p: "/" });
    expect(left({ path: "/ar/app/orders/3f2a" })[0]).toMatchObject({ p: "/app/orders/*" });
    expect(left({ path: "/de/p/ronja-feldkamp" })[0]).toMatchObject({ p: "/p/*" });
    expect(left({ path: "/de/p/x/media-kit" })[0]).toMatchObject({ p: "/p/*/media-kit" });
    expect(left({ path: "/mira", own: 1 })[0]).toMatchObject({ p: "/u/*" });
    expect(left({ path: "/mira/projekt-1", own: 1 })[0]).toMatchObject({ p: "/u/*/*" });
    expect(left({ path: "/mira/media-kit", own: 1 })[0]).toMatchObject({ p: "/u/*/media-kit" });
    expect(JSON.stringify(left({ path: "/mira/projekt-1", own: 1 }))).not.toContain("mira");
  });

  it("takes an entry still waiting in the observer and stops at the limits", () => {
    const page = browser();
    page.pending["largest-contentful-paint"] = [{ startTime: 120_000 }];
    page.emit("event", { interactionId: 1, duration: 9000 });
    page.emit("layout-shift", { startTime: 10, value: 3 });
    page.hide();
    expect(page.bodies()).toEqual([{ t: "w", p: "/preise", l: LIMITS.lcp.most, i: LIMITS.inp.most, c: LIMITS.cls.most }]);
  });

  it("tells no movement of a page without a main content: one that only sends on does not count as still", () => {
    const page = browser({ path: "/de/app" });
    page.location.pathname = "/de/login";
    page.emit("largest-contentful-paint", { startTime: 400 });
    page.hide();
    page.leave();
    expect(page.bodies()).toEqual([]);
  });

  it("adds up jumps less than a second apart for five seconds from the first one, not from the start of the page", () => {
    const jumps = (count: number) => Array.from({ length: count }, (_, at) => ({ startTime: 900 * (at + 1), value: 0.05 }));
    const page = browser();
    page.emit("largest-contentful-paint", { startTime: 500 });
    // 900 to 5,400 ms are one window of 0.30; the seventh, 5,400 ms after the first, opens the next one.
    page.emit("layout-shift", ...jumps(7));
    page.hide();
    expect(page.bodies()[0]).toMatchObject({ c: 30 });
  });

  it("starts a new window after a second without a jump and after five seconds of them", () => {
    const told = (...times: number[]) => {
      const page = browser();
      page.emit("largest-contentful-paint", { startTime: 100 });
      page.emit("layout-shift", ...times.map((startTime) => ({ startTime, value: 0.05 })));
      page.hide();
      return page.bodies()[0]!.c;
    };
    expect(told(1000, 1900, 2800)).toBe(15);
    expect(told(1000, 2100, 3200)).toBe(5);
    expect(told(1000, 1900, 2800, 3700, 4600, 5500, 6400)).toBe(30);
    // The five seconds of a later window count from its own first jump.
    expect(told(1000, 7000, 7900, 8800)).toBe(15);
  });

  it("hears what the browser had measured before the script ran", () => {
    const page = browser({ before: { "largest-contentful-paint": [{ startTime: 300 }], "layout-shift": [{ startTime: 200, value: 0.07 }], event: [{ interactionId: 1, duration: 56 }] } });
    page.hide();
    expect(page.bodies()).toEqual([{ t: "w", p: "/preise", l: 300, i: 50, c: 7 }]);
  });

  it("asks for every answer of 40 ms and more, and takes the longest of one interaction, whichever comes last", () => {
    const page = browser();
    page.emit("event", { interactionId: 1, duration: 40 });
    page.emit("event", { interactionId: 2, duration: 152 }, { interactionId: 2, duration: 48 });
    page.hide();
    expect(page.bodies()).toEqual([{ t: "w", p: "/preise", i: 150 }]);
    const quick = browser();
    quick.emit("event", { interactionId: 1, duration: 40 });
    quick.hide();
    expect(quick.bodies()).toEqual([{ t: "w", p: "/preise", i: 50 }]);
  });

  it("knows a tap too quick for the browser's list of events by the first input", () => {
    const page = browser();
    page.emit("event", { interactionId: 1, duration: 8 });
    page.emit("first-input", { interactionId: 1, duration: 8 });
    page.hide();
    expect(page.bodies()).toEqual([{ t: "w", p: "/preise", i: 0 }]);
  });

  it("sends when the page is unloaded without being hidden first, and never while it stays in view", () => {
    const page = browser();
    page.emit("largest-contentful-paint", { startTime: 900 });
    page.show();
    expect(page.sent).toEqual([]);
    page.leave();
    expect(page.bodies()).toEqual([{ t: "w", p: "/preise", l: 900, c: 0 }]);
  });

  it("takes the third worst of 120 interactions", () => {
    const page = browser({ interactions: 120 });
    page.emit("event", ...Array.from({ length: 5 }, (_, at) => ({ interactionId: at + 1, duration: 100 * (at + 1) })));
    page.hide();
    expect(page.bodies()[0]).toMatchObject({ i: 300 });
  });

  it("ends the measurement at a step to another address", () => {
    const page = browser();
    page.emit("largest-contentful-paint", { startTime: 500 });
    page.location.pathname = "/de/hilfe";
    page.emit("layout-shift", { startTime: 9000, value: 0.4 });
    page.emit("largest-contentful-paint", { startTime: 7000 });
    page.hide();
    expect(page.bodies()).toEqual([{ t: "w", p: "/preise", l: 500, c: 0 }]);
  });

  it.each<[string, Options]>([
    ["Global Privacy Control", { gpc: true }],
    ["Do Not Track", { dnt: "1" }],
    ["a background tab", { visibility: "hidden" }],
    ["a prerendered page", { visibility: "prerender" }],
    ["the checkout", { path: "/de/checkout/pro" }],
    ["the booking page", { path: "/de/termin" }],
    ["a prepared page's booking page", { path: "/de/p/ronja-feldkamp/termin" }],
    ["a creator's booking page", { path: "/mira/termin", own: 1 }],
    ["a paused page", { marks: ["data-page-paused"] }],
    ["an address nobody has", { path: "/de/mira", marks: ["data-missing"] }],
  ])("sends nothing for %s", (_, options) => {
    expect(left(options)).toEqual([]);
  });

  it.each<[string, Options]>([
    ["in the server's HTML", { path: "/de/mira" }],
    ["drawn by the browser, whose document had loaded before", { path: "/de/p/mira", drawn: true }],
  ])("never sends a mistyped name, also after a click from the not-found page to another one: %s", (_, options) => {
    const marks = ["data-missing"];
    const page = browser({ ...options, marks });
    page.emit("largest-contentful-paint", { startTime: 900 });
    if (!options.drawn) page.loaded();
    marks.length = 0;
    page.location.pathname = "/de/templates";
    page.emit("layout-shift", { startTime: 100, value: 0.2 });
    page.hide();
    page.leave();
    expect(page.sent).toEqual([]);
  });

  it("sends only what the browser can measure, and nothing when it measures nothing", () => {
    // An older Safari: no "event" entries, so no answer to a tap, and no layout shifts.
    const old = browser({ types: ["largest-contentful-paint", "first-input"] });
    old.emit("largest-contentful-paint", { startTime: 800 });
    old.emit("first-input", { interactionId: 1, duration: 300 });
    old.hide();
    expect(old.bodies()).toEqual([{ t: "w", p: "/preise", l: 800 }]);
    expect(left({ types: null })).toEqual([]);
  });

  it("cannot break the page's other scripts: each one before it ends its statement", () => {
    for (const before of [themeInitScript, navPanelInitScript, installPromptInitScript, launchQueueInitScript]) expect(before.endsWith(";")).toBe(true);
    for (const own of [0, 1] as const) {
      expect(() => new vm.Script(themeInitScript + navPanelInitScript + installPromptInitScript + launchQueueInitScript + vitalsScript(own))).not.toThrow();
    }
  });

  it("goes into a template literal as it is and stays small", () => {
    for (const forbidden of ["</script", "`", "\\", "${"]) expect(vitalsScript(0), forbidden).not.toContain(forbidden);
    expect(gzipSync(vitalsScript(0)).length).toBeLessThanOrEqual(1300);
  });

  it("rounds to the steps and limits the server and the table check", () => {
    expect(vitalsScript(0)).toContain("step(lcp,100,1e4)");
    expect(vitalsScript(0)).toContain("],25,1e3)");
    expect(vitalsScript(0)).toContain("step(cls*100,1,50)");
    expect(LIMITS).toEqual({ lcp: { step: 100, most: 10_000 }, inp: { step: 25, most: 1_000 }, cls: { step: 1, most: 50 } });
    const migrations = path.resolve(import.meta.dirname, "../../../../../supabase/migrations");
    const sql = readFileSync(path.join(migrations, readdirSync(migrations).find((name) => name.endsWith("_web_vitals.sql")) ?? ""), "utf8");
    expect(sql).toContain("when 'lcp' then value between 0 and 10000 and value % 100 = 0");
    expect(sql).toContain("when 'inp' then value between 0 and 1000 and value % 25 = 0");
    expect(sql).toContain("else value between 0 and 50 end");
  });
});
