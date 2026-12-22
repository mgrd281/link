import { mkdirSync } from "node:fs";
import path from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { test, type Locator, type Page } from "@playwright/test";

/**
 * The screen matrix of the 2027 programme (docs/PROGRAMME.md, phase G.8): one helper for its standard acceptance
 * SA-2 (screenshots), SA-3 (axe with motion both ways) and SA-4 (forced colours). A spec builds the cells it needs with
 * `matrix()`, applies one with `applyCell()` before its first navigation, and uses `capture()`, `axe()` and
 * `scrollAndSettle()` on it.
 *
 * - Widths: 320, 360, 390, 768, 1024, 1440 and 1920 px (1920 for the dashboard and the team console). A cell without a
 *   width keeps the Playwright project's viewport (desktop 1440 × 900, mobile Pixel 7), as `e2e/a11y.spec.ts` does.
 * - Locales de, en and ar; colour schemes light and dark; motion `reduce` and `no-preference`.
 * - `forcedColors: true` adds a forced-colours cell per width, locale and scheme (SA-4), with motion reduced.
 * - `keyboard: true` adds the phone-with-fields variant: 360 × 640, and `keyboardOpen()` shrinks it to 360 × 380, the
 *   room an on-screen keyboard leaves. Chromium's emulation has no separate visual viewport, so the layout viewport
 *   shrinks with it (what `interactive-widget=resizes-content` does on a phone); a field that stays in view and a
 *   bar that stays reachable there stay so under a real keyboard too.
 * - Captures go to `test-results/matrix/<phase>/<name>--<cell>.png`.
 */

export const MATRIX_WIDTHS = [320, 360, 390, 768, 1024, 1440, 1920] as const;
export const MATRIX_LOCALES = ["de", "en", "ar"] as const;
export const MATRIX_SCHEMES = ["light", "dark"] as const;
export const MATRIX_MOTIONS = ["reduce", "no-preference"] as const;
/** The tags SA-3 runs: WCAG 2.2 AA. */
export const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

export type MatrixLocale = (typeof MATRIX_LOCALES)[number];
export type MatrixScheme = (typeof MATRIX_SCHEMES)[number];
export type MatrixMotion = (typeof MATRIX_MOTIONS)[number];

export interface Cell {
  /** Viewport width; undefined keeps the project's viewport. */
  width?: number;
  height?: number;
  locale: MatrixLocale;
  scheme: MatrixScheme;
  motion: MatrixMotion;
  forcedColors?: boolean;
  /** The 360 × 640 cell whose spec calls `keyboardOpen()` once a field has focus. */
  keyboard?: boolean;
}

export interface MatrixOptions {
  /** Widths to run; `[undefined]` (the default) keeps the project's viewport. */
  widths?: readonly (number | undefined)[];
  locales?: readonly MatrixLocale[];
  schemes?: readonly MatrixScheme[];
  motions?: readonly MatrixMotion[];
  /** Adds forced-colours cells (SA-4): one per width, locale and scheme, motion reduced. */
  forcedColors?: boolean;
  /** Adds the 360 × 640 "keyboard open" cell per locale and scheme, motion reduced. */
  keyboard?: boolean;
}

/** A phone is as tall as the common phones of its width; tablets and desktops as their usual screens. */
export function heightFor(width: number): number {
  if (width <= 320) return 568;
  if (width <= 360) return 740;
  if (width <= 390) return 844;
  if (width <= 768) return 1024;
  if (width <= 1024) return 768;
  if (width <= 1440) return 900;
  return 1080;
}

/** Every cell of the options, in a stable order (width, locale, scheme, motion), then forced colours, then keyboard. */
export function matrix(options: MatrixOptions = {}): Cell[] {
  const widths = options.widths ?? [undefined];
  const locales = options.locales ?? MATRIX_LOCALES;
  const schemes = options.schemes ?? MATRIX_SCHEMES;
  const motions = options.motions ?? MATRIX_MOTIONS;
  const sized = (width: number | undefined) => (width === undefined ? {} : { width, height: heightFor(width) });
  const cells: Cell[] = [];
  for (const width of widths) for (const locale of locales) for (const scheme of schemes) for (const motion of motions) cells.push({ ...sized(width), locale, scheme, motion });
  if (options.forcedColors) {
    for (const width of widths) for (const locale of locales) for (const scheme of schemes) cells.push({ ...sized(width), locale, scheme, motion: "reduce", forcedColors: true });
  }
  if (options.keyboard) {
    for (const locale of locales) for (const scheme of schemes) cells.push({ width: 360, height: 640, locale, scheme, motion: "reduce", keyboard: true });
  }
  return cells;
}

/** A cell's name for test titles and file names: "ar-390-dark-motion", "de-light", "en-360-light-keyboard". */
export function cellName(cell: Cell): string {
  return [
    cell.locale,
    cell.width === undefined ? null : String(cell.width),
    cell.scheme,
    cell.motion === "no-preference" ? "motion" : null,
    cell.forcedColors ? "forced" : null,
    cell.keyboard ? "keyboard" : null,
  ]
    .filter((part) => part !== null)
    .join("-");
}

/** Applies a cell's media and viewport. Call before the first navigation (or again before a reload). */
export async function applyCell(page: Page, cell: Cell): Promise<void> {
  await page.emulateMedia({ colorScheme: cell.scheme, reducedMotion: cell.motion, forcedColors: cell.forcedColors ? "active" : "none" });
  if (cell.width !== undefined) await page.setViewportSize({ width: cell.width, height: cell.height ?? heightFor(cell.width) });
}

/** The "keyboard open" state of a keyboard cell: 360 × 380 (see the header). */
export async function keyboardOpen(page: Page): Promise<void> {
  await page.setViewportSize({ width: 360, height: 380 });
}

/**
 * Writes a capture of the cell to `test-results/matrix/<phase>/<name>--<cell>.png`: the full page, the viewport
 * (`fullPage: false`) or one part of a long page (`of`). For a part the window grows to its height and shrinks back, so
 * no sticky header or tab bar lies across it.
 */
export async function capture(page: Page, phase: string, name: string, cell: Cell, options: { fullPage?: boolean; of?: Locator } = {}): Promise<string> {
  const dir = path.join(import.meta.dirname, "..", "test-results", "matrix", phase);
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name.replace(/[^\w.-]+/g, "_")}--${cellName(cell)}.png`);
  const animations = cell.motion === "reduce" ? "disabled" : "allow";
  if (!options.of) {
    await page.screenshot({ path: file, fullPage: options.fullPage ?? true, animations });
    return file;
  }
  const size = page.viewportSize();
  const height = (await options.of.boundingBox())?.height ?? 0;
  if (size) await page.setViewportSize({ width: size.width, height: Math.ceil(height) + 2 * size.height });
  await options.of.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
  await options.of.screenshot({ path: file, animations });
  if (size) await page.setViewportSize(size);
  return file;
}

/** axe (SA-3 tags) on the page or on one part of it; each violation as one line. */
export async function axe(page: Page, include?: string): Promise<string[]> {
  let builder = new AxeBuilder({ page }).withTags(AXE_TAGS);
  if (include) builder = builder.include(include);
  const results = await builder.analyze();
  return results.violations.map((v) => `${v.id} (${v.impact ?? "?"}): ${String(v.nodes.length)}× — ${v.nodes[0]?.target.join(" ") ?? ""}`);
}

/** What `settle()` did: whether the page came to rest by itself, and what it had to bring to rest. */
export interface Settled {
  /** Every time-based animation finished by itself (or was a loop, paused, idle or tied to the scroll). */
  settled: boolean;
  /** The animations `settle()` finished itself (`name on target`): too long to wait for, or still running at the timeout. */
  finished: string[];
  /** Of those, the ones that were changing the opacity of an element with text: words a reader met half faded. */
  fading: string[];
}

/**
 * Waits until React has hydrated everything inside `scope` (a selector): every element there carries React's fiber,
 * then two frames, so the hydration has been committed. Before that a click is the browser's alone, and a node a test
 * adds is thrown away when React meets it. The network going quiet is not enough on a busy machine: an island's code
 * can have arrived and still not have run.
 */
export async function hydrated(page: Page, scope: string): Promise<void> {
  await page.waitForFunction((selector) => {
    const elements = [...document.querySelectorAll(`${selector} *`)];
    return elements.length > 0 && elements.every((element) => Object.keys(element).some((key) => key.startsWith("__reactFiber")));
  }, scope);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

/**
 * Brings the page's animations to rest, deterministically: two frames first (so a scroll that just happened has
 * reached the scroll timelines), then it waits for every running time-based animation to end by itself (an endless
 * loop, a paused or idle one and a scroll-driven one count as at rest). One that cannot end within `timeout` (the hero
 * deck's 9 s pages, a long wall) is finished at once with `animation.finish()`, and so is anything still running at
 * the timeout, so axe always meets the same state, never wherever a long clock happened to be. Finishing can start the
 * next one (the deck turns its page on `animationend`): those are finished too, up to 50 times. Never a fixed wait.
 * Every animation it finished is reported, and those that were fading an element with text are reported apart: the
 * caller fails on them.
 */
export async function settle(page: Page, timeout = 5_000): Promise<Settled> {
  return page.evaluate(async (limit) => {
    const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
    await frame();
    await frame();
    const finished: string[] = [];
    const fading: string[] = [];
    const describe = (animation: Animation) => {
      const target = animation.effect instanceof KeyframeEffect ? animation.effect.target : null;
      const name = animation instanceof CSSAnimation ? animation.animationName : animation instanceof CSSTransition ? `transition ${animation.transitionProperty}` : animation.id || "animation";
      const where = target ? `${target.tagName.toLowerCase()}${target.id ? `#${target.id}` : ""}${typeof target.className === "string" && target.className ? `.${target.className.trim().split(/\s+/).slice(0, 3).join(".")}` : ""}` : "?";
      return { label: `${name} on ${where}`, target };
    };
    const running = () =>
      document.getAnimations().filter((animation) => {
        if (animation.playState !== "running") return false;
        if (!(animation.timeline instanceof DocumentTimeline)) return false;
        return animation.effect?.getComputedTiming().iterations !== Infinity;
      });
    const bringToRest = (animation: Animation) => {
      const { label, target } = describe(animation);
      finished.push(label);
      const opacity = animation.effect instanceof KeyframeEffect && animation.effect.getKeyframes().some((keyframe) => "opacity" in keyframe);
      if (opacity && target instanceof HTMLElement && target.innerText.trim() !== "") fading.push(label);
      animation.finish();
    };
    const deadline = performance.now() + limit;
    let rounds = 0;
    for (;;) {
      const now = running();
      if (now.length === 0) return { settled: true, finished, fading };
      const late = performance.now() >= deadline;
      const long = now.filter((animation) => {
        const timing = animation.effect?.getComputedTiming();
        const end = Number(timing?.endTime ?? 0);
        const at = Number(timing?.localTime ?? 0);
        return late || end - at > deadline - performance.now();
      });
      if (long.length > 0) {
        if (++rounds > 50) return { settled: false, finished, fading };
        long.forEach(bringToRest);
      }
      await frame();
      if (late && running().length === 0) return { settled: false, finished, fading };
    }
  }, timeout);
}

/**
 * The page's sections, as CSS selectors in document order: the outermost `section` elements inside `main` (or the
 * body when there is no `main`), else `main`'s children; only those with a box. Each gets a `data-matrix-section`
 * index so the selector stays valid while the page reveals.
 */
export async function sections(page: Page, limit = 40): Promise<string[]> {
  const count = await page.evaluate((max) => {
    const root = document.querySelector("main") ?? document.body;
    const outermost = [...root.querySelectorAll("section")].filter((element) => {
      const outer = element.parentElement?.closest("section");
      return !outer || !root.contains(outer);
    });
    const list = (outermost.length > 0 ? outermost : [...root.children]).filter((element) => element.getBoundingClientRect().height > 0).slice(0, max);
    list.forEach((element, index) => element.setAttribute("data-matrix-section", String(index)));
    return list.length;
  }, limit);
  return Array.from({ length: count }, (_, index) => `[data-matrix-section="${String(index)}"]`);
}

/**
 * SA-3's motion pass: scrolls each section so its top stands in the lower third of the viewport (where a reveal is
 * still under way when it is tied to the scroll), settles, and runs `check` on it. Returns every line `check` returns,
 * prefixed with the section, and a line for each animation `settle()` found fading text it had to finish; what it
 * finished is attached to the test as a "brought to rest" annotation.
 */
export async function scrollAndSettle(page: Page, check: (section: string) => Promise<string[]>): Promise<string[]> {
  const found: string[] = [];
  for (const section of await sections(page)) {
    await page.evaluate((selector) => {
      const element = document.querySelector(selector);
      if (!element) return;
      const top = element.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({ top: Math.max(0, top - (window.innerHeight * 2) / 3), behavior: "instant" });
    }, section);
    const rest = await settle(page);
    if (rest.finished.length > 0) test.info().annotations.push({ type: "brought to rest", description: `${section}: ${rest.finished.join(", ")}` });
    for (const label of rest.fading) found.push(`${section}: text still fading after the wait (${label})`);
    for (const line of await check(section)) found.push(`${section}: ${line}`);
  }
  return found;
}

/**
 * The time-based animations running now (`name on target`), endless loops included: with reduced motion this is empty
 * once the page has loaded (SA-3, D1: nothing moves on its own). Scroll-driven ones are not counted (they move only
 * with the reader's scroll, and reduced motion takes their movement out in CSS).
 */
export async function runningAnimations(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
    return document
      .getAnimations()
      .filter((animation) => animation.playState === "running" && animation.timeline instanceof DocumentTimeline)
      .map((animation) => {
        const target = animation.effect instanceof KeyframeEffect ? animation.effect.target : null;
        const name = animation instanceof CSSAnimation ? animation.animationName : animation instanceof CSSTransition ? `transition ${animation.transitionProperty}` : animation.id || "animation";
        return `${name} on ${target ? target.tagName.toLowerCase() + (typeof target.className === "string" && target.className ? `.${target.className.trim().split(/\s+/).slice(0, 3).join(".")}` : "") : "?"}`;
      });
  });
}
