import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it, vi } from "vitest";

import { hiddenEdges, scrollCue } from "./scroll-cue";

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => readFileSync(path.join(SRC, file), "utf8");

/** A row as the browser gives it, as far as the cue reads it. */
function row(scrollWidth: number, { clientWidth = 300, children = 2 } = {}) {
  const attributes = new Map<string, string>();
  const listeners = new Map<string, () => void>();
  return {
    scrollLeft: 0,
    clientWidth,
    scrollWidth,
    children: Array.from({ length: children }, (_, index) => ({ index })),
    attributes,
    setAttribute: (name: string, value: string) => attributes.set(name, value),
    removeAttribute: (name: string) => attributes.delete(name),
    addEventListener: (name: string, listener: () => void) => listeners.set(name, listener),
    removeEventListener: (name: string) => listeners.delete(name),
    listeners,
    scrollTo(left: number) {
      this.scrollLeft = left;
      listeners.get("scroll")?.();
    },
  };
}

const observers: { measure: () => void; seen: unknown[]; gone: boolean }[] = [];
vi.stubGlobal(
  "ResizeObserver",
  class {
    readonly own;
    constructor(measure: () => void) {
      this.own = { measure, seen: [] as unknown[], gone: false };
      observers.push(this.own);
    }
    observe(element: unknown) {
      this.own.seen.push(element);
      this.own.measure();
    }
    disconnect() {
      this.own.gone = true;
    }
  },
);
afterEach(() => observers.splice(0));

describe("the cue of a sideways row", () => {
  it("names the edges that hide more, in both reading directions", () => {
    const at = (scrollLeft: number) => hiddenEdges({ scrollLeft, clientWidth: 300, scrollWidth: 500 });
    expect([at(0), at(100), at(200)]).toEqual(["end", "start end", "start"]);
    // Arabic: the offsets run below zero.
    expect([at(-100), at(-200)]).toEqual(["start end", "start"]);
    // Half a pixel of rounding is no hidden content.
    expect(hiddenEdges({ scrollLeft: 0, clientWidth: 300, scrollWidth: 301 })).toBeNull();
  });

  it("follows the scroll and the widths, and leaves nothing behind", () => {
    const element = row(500);
    const stop = scrollCue(element as unknown as HTMLElement);
    expect(element.attributes.get("data-more")).toBe("end");
    expect(observers[0]?.seen).toEqual([element, ...element.children]);
    element.scrollTo(200);
    expect(element.attributes.get("data-more")).toBe("start");
    element.scrollLeft = 0;
    element.scrollWidth = 300;
    observers[0]?.measure();
    expect(element.attributes.has("data-more")).toBe(false);
    stop?.();
    expect(observers[0]?.gone).toBe(true);
    expect(element.listeners.size).toBe(0);
    expect(scrollCue(null)).toBeUndefined();
  });

  it("is drawn by the utility: mirrored in Arabic, none in forced colours and none over a focus ring", () => {
    const css = read("app/styles/marketing.css");
    const utility = /@utility scroll-cue \{[\s\S]*?\n\}/.exec(css)?.[0] ?? "";
    expect(utility).toContain("mask-image: linear-gradient(");
    expect(utility).toMatch(/&:is\(\[dir="rtl"\] \*\) \{\s*--cue-side: to left;/);
    // Inside the rule that draws it: outside, its lower specificity would lose to it.
    expect(utility).toMatch(/&\[data-more\] \{\s*mask-image: linear-gradient\([^;]*;\s*@media \(forced-colors: active\) \{\s*mask-image: none;/);
    expect(utility).toMatch(/&:focus-visible,\s*&:has\(:focus-visible\) \{\s*mask-image: none;/);
  });

  it.each([
    ["features/admin/charts.tsx", 1],
    ["features/marketing/playground.tsx", 3],
  ])("%s: each of its sideways rows has it", (file, count) => {
    const rows = [...read(file).matchAll(/className="[^"]*\boverflow-x-auto\b[^"]*"/g)].map(([classes]) => classes);
    expect(rows).toHaveLength(count);
    for (const classes of rows) expect(classes).toMatch(/\bscroll-cue\b/);
    expect(read(file).match(/\bscrollCue\b/g)?.length).toBeGreaterThan(count);
  });
});
