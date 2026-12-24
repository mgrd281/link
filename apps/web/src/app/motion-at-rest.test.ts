import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Readable at rest (programme D1): the motion in the style sheets (globals.css is made of the parts under styles/, creator
 * pages have two of them) and on creator pages, checked in the CSS itself.
 *
 * - No endless loop anywhere (WCAG 2.2.2; ADR 0036: decorative motion makes one pass and rests). Creator pages have no
 *   pause control, so everything on them that moves by itself is over within five seconds (duration × iterations +
 *   delay): the still's settle, the aurora, the halo, the grid, the caret's blinks and the live dot's pulses.
 * - What the scroll drives into view never fades or blurs: wherever a reader stops scrolling, the words are whole and
 *   at full contrast (WCAG 1.4.3). Only a hero leaving the screen (an `exit` range) may fade.
 * - No keyframes animate a filter (a blurred reveal; the hero's blur that held back its photo).
 * - The hero's entrance is over within 400 ms.
 */

const ROOT = path.resolve(import.meta.dirname, "..");
const css = ["globals.css", "styles/dashboard.css", "styles/base.css", "styles/poster.css", "styles/marketing.css"].map((file) => readFileSync(path.join(ROOT, "app", file), "utf8")).join("\n");
const theme = readFileSync(path.resolve(ROOT, "../../../packages/tokens/dist/tailwind/theme.css"), "utf8");

/** A token's value in milliseconds (`--duration-slow: 320ms`). */
function ms(name: string): number {
  const match = new RegExp(`--duration-${name}:\\s*(\\d+)ms`).exec(theme);
  if (!match?.[1]) throw new Error(`no token --duration-${name}`);
  return Number(match[1]);
}

/** The body of the block that opens at `start` (the index of its `{`), braces matched. */
function body(source: string, start: number): string {
  let depth = 0;
  for (let i = start; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0) return source.slice(start + 1, i);
  }
  throw new Error("unbalanced braces");
}

function blocks(kind: "@utility" | "@keyframes"): Map<string, string> {
  const found = new Map<string, string>();
  for (const match of css.matchAll(new RegExp(`${kind}\\s+([\\w-]+)\\s*\\{`, "g"))) {
    const name = match[1];
    if (name) found.set(name, body(css, match.index + match[0].length - 1));
  }
  return found;
}

const utilities = blocks("@utility");
const keyframes = blocks("@keyframes");
/** Comments out, so a sentence about a rule never counts as the rule. */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "");

/** Every `animation:` shorthand in a utility (its nested rules included), as written. */
const animationsOf = (utility: string) => [...code(utilities.get(utility) ?? "").matchAll(/(?<![\w-])animation:\s*([^;]+);/g)].map((m) => m[1]?.trim() ?? "").filter((value) => value !== "none");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);
    return statSync(full).isDirectory() ? files(full) : [full];
  });
}

/** Splits an `animation` shorthand at its top-level spaces (a `calc(…)` stays one part). */
function parts(shorthand: string): string[] {
  const found: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of shorthand) {
    if (char === "(") depth++;
    if (char === ")") depth--;
    if (char === " " && depth === 0) {
      if (current) found.push(current);
      current = "";
    } else current += char;
  }
  if (current) found.push(current);
  return found;
}

/**
 * A time in milliseconds: `120ms`, `1.5s`, a duration token, or a `calc()`/`min()` of them, where any other custom
 * property takes the largest value it may have: its fallback, or (for an index like `--poster-i`) what `min()` caps.
 */
function time(value: string): number {
  const expression = value
    .replace(/var\(--duration-([\w-]+)\)/g, (_, name: string) => String(ms(name)))
    .replace(/var\(--[\w-]+,\s*([^)]+)\)/g, "$1")
    .replace(/(\d+(?:\.\d+)?)ms\b/g, "$1")
    .replace(/(\d+(?:\.\d+)?)s\b/g, (_, seconds: string) => String(Number(seconds) * 1000))
    .replace(/\bcalc\(/g, "(")
    .replace(/\bmin\(([^,()]+),\s*([^()]+)\)/g, "Math.max($1, $2)");
  return arithmetic(expression, value);
}

/** Reads `+ - * /`, parentheses, numbers and `Math.max(a, b)` (all a time token turns into); anything else throws. */
function arithmetic(expression: string, source: string): number {
  const tokens = expression.match(/Math\.max|\d+(?:\.\d+)?|[-+*/(),]/g) ?? [];
  if (tokens.join("") !== expression.replace(/\s+/g, "")) throw new Error(`cannot read the time ${source} (${expression})`);
  let at = 0;
  const next = () => tokens[at++] ?? "";
  const peek = () => tokens[at] ?? "";
  const want = (token: string) => {
    if (next() !== token) throw new Error(`cannot read the time ${source}`);
  };
  const factor = (): number => {
    const token = next();
    if (token === "-") return -factor();
    if (token === "(") {
      const value = sum();
      want(")");
      return value;
    }
    if (token === "Math.max") {
      want("(");
      const values = [sum()];
      while (peek() === ",") {
        next();
        values.push(sum());
      }
      want(")");
      return Math.max(...values);
    }
    if (!/^\d/.test(token)) throw new Error(`cannot read the time ${source}`);
    return Number(token);
  };
  const product = (): number => {
    let value = factor();
    while (peek() === "*" || peek() === "/") value = next() === "*" ? value * factor() : value / factor();
    return value;
  };
  const sum = (): number => {
    let value = product();
    while (peek() === "+" || peek() === "-") value = next() === "+" ? value + product() : value - product();
    return value;
  };
  const value = sum();
  if (at !== tokens.length) throw new Error(`cannot read the time ${source}`);
  return value;
}

const TIME = /^(?:-?\d|calc\(|var\(--duration-)/;

/** The duration, delay and iteration count an `animation` shorthand sets (CSS's own order: the first time is the duration). */
function timing(shorthand: string): { duration: number; delay: number; iterations: number } {
  const values = parts(shorthand).slice(1);
  const times = values.filter((part) => TIME.test(part) && !/^\d+(?:\.\d+)?$/.test(part));
  const count = values.find((part) => /^\d+(?:\.\d+)?$/.test(part) || part === "infinite");
  return {
    duration: times[0] ? time(times[0]) : 0,
    delay: times[1] ? time(times[1]) : 0,
    iterations: count === undefined ? 1 : count === "infinite" ? Infinity : Number(count),
  };
}

describe("no endless motion (WCAG 2.2.2, ADR 0036)", () => {
  it("the style sheets have no infinite animation", () => {
    expect(code(css)).not.toMatch(/\binfinite\b/);
  });

  it("creator pages use no endless utility (pulse, spin, ping, bounce) and no infinite loop", () => {
    const sources = ["features/directions", "features/previews"]
      .flatMap((dir) => files(path.join(ROOT, dir)))
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file));
    expect(sources.length).toBeGreaterThan(20);
    const found = sources.filter((file) => /\banimate-(?:pulse|spin|ping|bounce)\b|\binfinite\b/.test(readFileSync(file, "utf8")));
    expect(found.map((file) => path.relative(ROOT, file))).toEqual([]);
  });

  it("mk-marquee-y (the website's wall, which holds on hover and keyboard focus) runs once, then rests", () => {
    const all = animationsOf("mk-marquee-y");
    expect(all).toHaveLength(1);
    expect(all[0]).toMatch(/^mk-marquee-y\s.*\s1(?:\s+both)?$/);
  });

  it("the caret blinks four times and the live dot pulses three times", () => {
    expect(animationsOf("poster-caret")).toEqual(["poster-blink calc(var(--duration-reveal) * 1.5) steps(1) 4"]);
    expect(animationsOf("poster-pulse")).toEqual(["poster-pulse calc(var(--duration-reveal) * 2) var(--ease-standard) 3"]);
  });

  // Every time-based animation of a creator page (a `poster-*` utility without a scroll timeline): once it has
  // started, it is over within five seconds, and most of all the ambient ones (WCAG 2.2.2's limit without a pause).
  const creator = [...utilities.keys()].filter((name) => name.startsWith("poster-") && !/animation-timeline\s*:/.test(code(utilities.get(name) ?? "")));
  it("finds the creator pages' moving utilities", () => {
    for (const name of ["poster-settle", "poster-glow", "poster-halo", "poster-grid", "poster-caret", "poster-pulse", "poster-rise"]) expect(creator).toContain(name);
  });
  it.each(creator.filter((name) => animationsOf(name).length > 0))("%s is over within five seconds", (utility) => {
    const delays = [...code(utilities.get(utility) ?? "").matchAll(/animation-delay:\s*([^;]+);/g)].map((m) => m[1]?.trim() ?? "0ms");
    for (const shorthand of animationsOf(utility)) {
      const { duration, delay, iterations } = timing(shorthand);
      const longestDelay = Math.max(delay, ...delays.map(time));
      expect(iterations, `${utility}: ${shorthand}`).not.toBe(Infinity);
      expect(duration * iterations + Math.max(0, longestDelay), `${utility}: ${shorthand}`).toBeLessThanOrEqual(5000);
    }
  });

  it("the timing reader understands the shorthand (so the test above cannot pass by misreading it)", () => {
    expect(timing("poster-drift var(--duration-marquee) ease-in-out calc(var(--duration-marquee) * var(--poster-phase, 0)) 1")).toEqual({ duration: 60_000, delay: 0, iterations: 1 });
    expect(timing("poster-turn var(--duration-showcase) linear 2")).toEqual({ duration: 15_000, delay: 0, iterations: 2 });
    expect(timing("poster-settle var(--duration-ambient) var(--ease-emphasized) both")).toEqual({ duration: 9000, delay: 0, iterations: 1 });
    expect(timing("poster-blink calc(var(--duration-reveal) * 1.5) steps(1) 4").duration).toBeCloseTo(1050);
    expect(time("calc(min(var(--poster-i, 0), 2) * var(--duration-micro) / 3)")).toBe(80);
  });
});

describe("readable at rest", () => {
  it("no keyframes animate a filter", () => {
    const blurred = [...keyframes].filter(([, rules]) => /\bfilter\s*:/.test(code(rules))).map(([name]) => name);
    expect(blurred).toEqual([]);
  });

  it("what the scroll drives into view never fades (only a hero leaving the screen may)", () => {
    const fading: string[] = [];
    let scrollDriven = 0;
    for (const [name, rules] of utilities) {
      const plain = code(rules);
      if (!/animation-timeline\s*:/.test(plain)) continue;
      const exitOnly = [...plain.matchAll(/animation-range\s*:\s*([^;]+);/g)].every((range) => /^exit\b/.test(range[1]?.trim() ?? ""));
      for (const [, frames] of plain.matchAll(/(?<![\w-])animation(?:-name)?:\s*([\w-]+)/g)) {
        if (!frames || frames === "none") continue;
        scrollDriven++;
        const animated = keyframes.get(frames);
        if (animated === undefined) throw new Error(`${name}: no @keyframes ${frames}`);
        if (/\bopacity\s*:/.test(code(animated)) && !exitOnly) fading.push(`${name} (${frames})`);
      }
    }
    expect(scrollDriven).toBeGreaterThan(10);
    expect(fading).toEqual([]);
  });

  it("no range ends at 100 %, which the build's second minifying pass turns into 0 %", () => {
    // lightningcss 1.33 writes "entry 0% exit 100%" as "entry exit", reads that as "exit 0%" the next time and writes so:
    // the example strip then stood at its far end before it was in view (review of D3, S1). A whole range of one name
    // ("contain 0% contain 100%") keeps its meaning in two passes.
    const ranges = [...code(css).matchAll(/animation-range(?:-end)?\s*:\s*([^;]+);/g)].map((match) => match[1]?.trim() ?? "");
    expect(ranges.length).toBeGreaterThan(10);
    expect(ranges.filter((range) => /(entry|exit|cover|contain)\s+100%$/.test(range) && !/^(\w+) 0% \1 100%$/.test(range))).toEqual([]);
  });

  it("the example strip follows its own place in the page, not the scroller around its row", () => {
    // `view()` takes the nearest scroller, and the strip's hides its overflow: it never scrolls.
    expect(code(utilities.get("mk-drift") ?? "")).toContain("animation-timeline: --mk-drift;");
    expect(code(utilities.get("mk-drift-view") ?? "")).toContain("view-timeline: --mk-drift block;");
    expect(readFileSync(path.join(ROOT, "features/marketing/strip.tsx"), "utf8")).toMatch(/<DriftScroller className="[^"]*\bmk-drift-view\b/);
  });

  it("the reveals keep their movement: a short rise, done once the first 160 px are in view", () => {
    expect(code(keyframes.get("mk-reveal") ?? "")).toMatch(/translate:\s*0 var\(--spacing-6\)/);
    expect(code(keyframes.get("poster-reveal") ?? "")).toMatch(/translate:\s*0 var\(--spacing-6\)/);
    expect(code(utilities.get("mk-reveal") ?? "")).toContain("animation-range: entry 0% entry calc(var(--spacing-20) * 2);");
    expect(code(utilities.get("poster-reveal") ?? "")).toContain("animation: poster-reveal linear both;");
  });

  it("the hero's entrance is over within 400 ms (at most three steps)", () => {
    const rule = code(utilities.get("poster-rise") ?? "");
    expect(rule).toContain("animation: poster-rise var(--duration-slow)");
    expect(rule).toContain("animation-delay: calc(min(var(--poster-i, 0), 2) * var(--duration-micro) / 3);");
    expect(ms("slow") + (2 * ms("micro")) / 3).toBeLessThanOrEqual(400);
  });
});
