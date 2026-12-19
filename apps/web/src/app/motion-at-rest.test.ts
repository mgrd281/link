import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Readable at rest (programme D1): the motion in globals.css and on creator pages, checked in the CSS itself.
 *
 * - No endless loop anywhere (WCAG 2.2.2; ADR 0036: decorative motion makes one pass and rests). Creator pages have no
 *   pause control, so their loops end on their own: the aurora and the grid once, the halo twice, the caret's blinks
 *   and the live dot's pulses within five seconds.
 * - What the scroll drives into view never fades or blurs: wherever a reader stops scrolling, the words are whole and
 *   at full contrast (WCAG 1.4.3). Only a hero leaving the screen (an `exit` range) may fade.
 * - No keyframes animate a filter (a blurred reveal; the hero's blur that held back its photo).
 * - The hero's entrance is over within 400 ms.
 */

const ROOT = path.resolve(import.meta.dirname, "..");
const css = readFileSync(path.join(ROOT, "app/globals.css"), "utf8");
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

describe("no endless motion (WCAG 2.2.2, ADR 0036)", () => {
  it("globals.css has no infinite animation", () => {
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

  it.each([
    ["poster-glow", "poster-drift", 1],
    ["poster-halo", "poster-turn", 2],
    ["poster-grid", "poster-pan", 1],
    ["mk-marquee-y", "mk-marquee-y", 1],
  ] as const)("%s: %s runs %i time(s), then rests", (utility, frames, count) => {
    const all = animationsOf(utility);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatch(new RegExp(`^${frames}\\s.*\\s${String(count)}(?:\\s+both)?$`));
  });

  it("the caret blinks four times and the live dot pulses three times, each within five seconds", () => {
    expect(animationsOf("poster-caret")).toEqual(["poster-blink calc(var(--duration-reveal) * 1.5) steps(1) 4"]);
    expect(ms("reveal") * 1.5 * 4).toBeLessThan(5000);
    expect(animationsOf("poster-pulse")).toEqual(["poster-pulse calc(var(--duration-reveal) * 2) var(--ease-standard) 3"]);
    expect(ms("reveal") * 2 * 3).toBeLessThan(5000);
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
