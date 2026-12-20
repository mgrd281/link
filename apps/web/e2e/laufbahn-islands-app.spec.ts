import { expect, test, type ConsoleMessage, type Page } from "@playwright/test";

import { applyCell, axe, cellName, matrix, runningAnimations, scrollAndSettle, type MatrixLocale } from "./matrix";

/**
 * Laufbahn after programme phase L (ADR 0069, dated update of 2026-12-20): the page is drawn by server components and
 * only four islands run in the browser (`signposted-bar.tsx` → `laufbahn-index.tsx`). An interaction lost when a module
 * turned server-only would be silent, so each island has an assertion of its own here: the bar's reveal, the section
 * switcher, the index and the app's downloads. Every page also hydrates without a warning, and passes axe (SA-3) in
 * de, en and ar with motion both ways through the screen matrix. Runs on desktop and mobile.
 */

const PAGES: Record<MatrixLocale, string> = { de: "/de/p/jonas-brandt", en: "/en/p/jonas-brandt", ar: "/ar/p/karim-nasser" };

/** What the iPhone app's document-start script does, plus a handler that records each message (ADR 0087). */
const APP_SCRIPT = `(() => {
  const mark = () => { document.documentElement.dataset.app = "ios"; };
  if (document.documentElement) mark();
  else new MutationObserver((_, observer) => { if (document.documentElement) { mark(); observer.disconnect(); } }).observe(document, { childList: true });
  window.linkyoApp = { platform: "ios", version: "1.0", bridge: 1 };
  window.__posted = [];
  window.webkit = { messageHandlers: { linkyo: { postMessage: (body) => window.__posted.push(JSON.parse(JSON.stringify(body))) } } };
})();`;

/** React's hydration complaints, in development words and as the production build's error numbers. */
const HYDRATION = /hydrat|Minified React error #(?:418|423|425)/i;

/** Collects every console error or warning and uncaught error that speaks of hydration. */
function hydrationWarnings(page: Page): string[] {
  const found: string[] = [];
  page.on("console", (message: ConsoleMessage) => {
    if ((message.type() === "error" || message.type() === "warning") && HYDRATION.test(message.text())) found.push(message.text());
  });
  page.on("pageerror", (error) => {
    if (HYDRATION.test(error.message)) found.push(error.message);
  });
  return found;
}

/** Waits until React has hydrated the islands: the bar's reveal has its observer once the name is gone. */
async function load(page: Page, url: string) {
  await page.addInitScript(() => window.localStorage.setItem("linkyo.privacy.v1", "essential"));
  const response = await page.goto(url);
  expect(response?.status(), url).toBe(200);
  await page.waitForLoadState("networkidle");
}

/** Scrolls until the name's foot is past the top of the window. */
async function pastName(page: Page) {
  await page.evaluate(() => {
    const name = document.querySelector("[data-lb-name]");
    if (!name) throw new Error("no name");
    window.scrollTo({ top: name.getBoundingClientRect().bottom + window.scrollY + 1, behavior: "instant" });
  });
}

test.describe("Laufbahn's islands each still work", () => {
  test("bar reveal: the app bar stays away while the name is on screen and comes in once it has passed", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await load(page, PAGES.de);
    const bar = page.locator(".poster-bar.lb-bar");
    await expect(bar).toHaveCount(1);
    await expect(bar).not.toHaveAttribute("data-lb-shown");
    await pastName(page);
    await expect(bar).toHaveAttribute("data-lb-shown", "");
    await expect(bar).toBeVisible();
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await expect(bar).not.toHaveAttribute("data-lb-shown");
  });

  test("section switcher: the bar's title names the section being read and opens the contents as a sheet", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await load(page, PAGES.de);
    // At the top the bar is away; scrolled to "Werdegang" by hand, its heading passes the reading line, the bar has
    // come in and its title names the section.
    await page.evaluate(() => {
      const heading = [...document.querySelectorAll("#page-content h2")].find((element) => element.textContent === "Werdegang");
      if (!heading) throw new Error("no Werdegang");
      window.scrollTo({ top: heading.getBoundingClientRect().top + window.scrollY - window.innerHeight * 0.2, behavior: "instant" });
    });
    const title = page.locator(".poster-bar").getByRole("button", { name: /Inhalt öffnen/u });
    await expect(title).toBeVisible();
    await expect(title).toContainText("Werdegang");
    await title.click();
    const sheet = page.getByRole("dialog", { name: "Inhalt" });
    await expect(sheet).toBeVisible();
    await expect(sheet.locator("ol [aria-current='true']")).toHaveText("Werdegang");
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  });

  test("index: on a tablet the chips mark the section a link leads to", async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await load(page, PAGES.de);
    const index = page.getByRole("navigation", { name: "Abschnitte" });
    await expect(index).toBeVisible();
    // Before anything is read the index marks where the reader is headed: the first section.
    await expect(index.locator("[aria-current='true']")).toHaveCount(1);
    await index.getByRole("link", { name: "Werdegang" }).click();
    await expect(page).toHaveURL(/#section-/u);
    await expect(index.locator("[aria-current='true']")).toHaveText("Werdegang");
  });

  test("app downloads: inside the iPhone app a press on the Lebenslauf hands the PDF to the app, never to the browser", async ({ page }) => {
    await page.addInitScript(APP_SCRIPT);
    await page.emulateMedia({ reducedMotion: "reduce" });
    let downloads = 0;
    page.on("download", () => {
      downloads += 1;
    });
    await load(page, PAGES.de);
    const cv = page.locator("[data-hero-actions] a[data-app-download]").first();
    await expect(cv).toBeVisible();
    const filename = await cv.getAttribute("download");
    expect(filename).toMatch(/\.pdf$/u);
    await cv.click();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __posted: { type: string }[] }).__posted.filter((message) => message.type === "download").length), { timeout: 15_000 })
      .toBe(1);
    const [sent] = await page.evaluate(() => (window as unknown as { __posted: { type: string; name: string; base64: string }[] }).__posted.filter((message) => message.type === "download"));
    expect(sent?.name).toBe(filename);
    expect(Buffer.from(sent?.base64 ?? "", "base64").subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(downloads).toBe(0);
    // Still on the page: the press was taken over, not followed.
    expect(new URL(page.url()).pathname).toBe(PAGES.de);
  });
});

test.describe("hydration and axe (SA-3), de, en and ar, motion both ways", () => {
  for (const cell of matrix({ schemes: ["light"] })) {
    test(`${PAGES[cell.locale]} ${cellName(cell)}`, async ({ page }) => {
      test.setTimeout(120_000);
      const warnings = hydrationWarnings(page);
      await applyCell(page, cell);
      await load(page, PAGES[cell.locale]);
      if (cell.motion === "reduce") {
        expect(await runningAnimations(page)).toEqual([]);
        expect(await axe(page)).toEqual([]);
      } else {
        expect(await scrollAndSettle(page, () => axe(page))).toEqual([]);
      }
      // The islands are live: past the name the bar comes in.
      await pastName(page);
      await expect(page.locator(".poster-bar.lb-bar")).toHaveAttribute("data-lb-shown", "");
      expect(warnings).toEqual([]);
    });
  }
});
