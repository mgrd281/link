import { expect, type Page, type TestInfo } from "@playwright/test";

import { gzipSize } from "../scripts/check-route-budgets.mjs";

/**
 * Speed probes for e2e specs (programme phase G.1), reused by later phases (SA-5: no INP regression on changed screens).
 *
 * - `recordScripts(page)`: every script the page fetches from its own origin, with the time it arrived and its gzip size
 *   (zlib's default level, as `next start` sends it and scripts/check-route-budgets.mjs counts), prefetches included.
 * - `installInteractionProbe(page)` before the first navigation, then `interactions(page)`: an INP proxy from the
 *   Event Timing API (`PerformanceObserver` with `event` entries): the duration of each interaction (entries that carry
 *   an `interactionId`, the longest entry per interaction), from input to the next paint.
 * - `pagesFetchedAhead(page)`: the pages Next fetched before anybody pressed; `expectOnlyTheLinkMeant` walks one page with it.
 */

export interface ScriptRecord {
  url: string;
  /** Milliseconds after `recordScripts` was called. */
  at: number;
  gzip: number;
}

/** Starts recording the page's own scripts; read the list it returns once the window of interest has passed. */
export function recordScripts(page: Page): ScriptRecord[] {
  const started = Date.now();
  const records: ScriptRecord[] = [];
  page.on("response", (response) => {
    const url = new URL(response.url());
    // The app's own scripts: Next's chunks (a prefetch fetches them as `script` or `other`, so the address decides).
    if (!url.pathname.startsWith("/_next/") || !url.pathname.endsWith(".js")) return;
    const at = Date.now() - started;
    void response
      .body()
      .then((body) => records.push({ url: url.pathname, at, gzip: gzipSize(body) }))
      .catch(() => undefined);
  });
  return records;
}

/** The scripts that arrived within `ms`, counted once per address. */
export function scriptsWithin(records: readonly ScriptRecord[], ms: number): { count: number; gzip: number } {
  const seen = new Map<string, number>();
  for (const record of records) if (record.at <= ms && !seen.has(record.url)) seen.set(record.url, record.gzip);
  return { count: seen.size, gzip: [...seen.values()].reduce((sum, size) => sum + size, 0) };
}

/** The pages Next has fetched ahead of a click so far, by their path. */
export function pagesFetchedAhead(page: Page): string[] {
  const paths: string[] = [];
  page.on("request", (request) => {
    if (request.headers()["next-router-prefetch"] !== undefined) paths.push(new URL(request.url()).pathname);
  });
  return paths;
}

/** On `path` no page is fetched for a click nobody made, down to the footer; the one behind `link` is once somebody is about to open it. */
export async function expectOnlyTheLinkMeant(page: Page, { path, link, leadsTo }: { path: string; link: string; leadsTo: string }): Promise<void> {
  const ahead = pagesFetchedAhead(page);
  expect((await page.goto(path))?.status()).toBe(200);
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
  });
  // Next fetches what comes into view after a moment; the window is the measure itself.
  await page.waitForTimeout(2_000);
  expect(ahead).toEqual([]);
  await page.locator(link).last().focus();
  await expect.poll(() => ahead).toContain(leadsTo);
  expect([...new Set(ahead)]).toEqual([leadsTo]);
}

/** Observes Event Timing entries from the first paint on (call before the first navigation). */
export async function installInteractionProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const durations = new Map<number, number>();
    Object.assign(window, { __interactions: durations });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { interactionId?: number })[]) {
        if (!entry.interactionId) continue;
        durations.set(entry.interactionId, Math.max(durations.get(entry.interactionId) ?? 0, entry.duration));
      }
      // Event Timing's lowest threshold (16 ms): shorter interactions count as 16 ms or are not reported.
    }).observe({ type: "event", buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
  });
}

/** The interactions so far: how many, and the slowest (the INP of a page with fewer than 50 interactions). */
export async function interactions(page: Page): Promise<{ count: number; worst: number }> {
  // Event Timing reports an interaction after its next paint: two frames let the last one arrive.
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 0)))));
  return page.evaluate(() => {
    const durations = [...((window as unknown as { __interactions?: Map<number, number> }).__interactions?.values() ?? [])];
    return { count: durations.length, worst: durations.reduce((max, value) => Math.max(max, value), 0) };
  });
}

/** Attaches a measured value to the test's report (shown in the HTML report and the JSON reporter). */
export function report(info: TestInfo, name: string, value: string): void {
  info.annotations.push({ type: name, description: value });
}
