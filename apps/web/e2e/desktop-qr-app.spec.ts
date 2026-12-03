import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { qrModules } from "../src/lib/qr";
import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";

/**
 * The QR code of a page on computers (ADR 0101, spec §10.3 A): on a computer every public creator page shows a small
 * box with a QR code of its own address, beside the page where there is free room (`column`, and `work` from 2xl) and
 * otherwise at the page's end (`work` below 2xl, `full`). Server-rendered SVG with no script: phones, tablets, short
 * windows (for the fixed box), print and the open privacy settings never show it. Demo build: the visitor side lives
 * on the /p examples (their codes hold their own /p address, with no `?src=qr` marker), the switch in Settings ›
 * Sichtbarkeit works in the demo store. The /u pages are in visibility-app.spec.ts (stub) and analytics-real.spec.ts.
 *
 * The /p pages are prerendered at build, so the build must run with the PORT the tests use (`siteUrl()` reads it):
 * the code's address is compared with `qrModules` of `${baseURL}/…` byte for byte.
 */

const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;
const STORAGE_KEY = "linkyo.demo.v1";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
/** `DQR_SHOTS=<dir>` also saves screenshots of what the cases look at (spec §10.4). */
const SHOTS = process.env.DQR_SHOTS ?? "";

/** The example pages and the fit their template gives (spec §2.2), with the page's own language. */
const COLUMN = { path: "/de/p/lou-ferreira", locale: "de" } as const; // Nocturne
const COLUMN_AR = { path: "/ar/p/salma-rahhal", locale: "ar" } as const; // Daylight, Arabic
const WORK = { path: "/de/p/ronja-feldkamp", locale: "de" } as const; // Werkbogen
const FULL = [
  { path: "/de/p/sevag-ghazarian-2131af", template: "Laufbahn" },
  { path: "/de/p/merle-kastorf", template: "Leuchttisch" },
] as const;

const box = (page: Page, locale: Locale) => page.getByRole("complementary", { name: MESSAGES[locale].creator.desktopQr.title });
const aside = (page: Page) => page.locator("aside[data-desktop-qr]");

async function axe(page: Page) {
  // A colour scheme just switched starts colour transitions: axe waits until they ran (LEFTOVERS 23).
  await page.evaluate(() => Promise.all(document.getAnimations().filter((animation) => animation instanceof CSSTransition).map((animation) => animation.finished.catch(() => undefined))));
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`);
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOTS}/${name}-${test.info().project.name}.png` });
}

interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

/** The box, its card, the page's main and footers, the dock and the compact bar, as the page lays them out now. */
async function layout(page: Page) {
  return page.evaluate(() => {
    const rect = (element: Element | null | undefined): Rect | null => {
      if (!element) return null;
      const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
      return { left, right, top, bottom, width, height };
    };
    const element = document.querySelector<HTMLElement>("aside[data-desktop-qr]");
    const style = element ? getComputedStyle(element) : null;
    const footers = [...document.querySelectorAll("footer")].filter((footer) => footer.getBoundingClientRect().height > 0);
    const bar = document.querySelector<HTMLElement>("section.poster-bar");
    return {
      fit: element?.dataset.desktopQr ?? null,
      position: style?.position ?? null,
      display: style?.display ?? null,
      visibility: style?.visibility ?? null,
      aside: rect(element),
      card: rect(element?.firstElementChild),
      main: rect(document.querySelector("main")),
      footer: footers.length > 0 ? Math.max(...footers.map((footer) => footer.getBoundingClientRect().bottom)) : null,
      dock: document.querySelector("[data-dock][data-shown]") ? rect(document.querySelector("[data-dock][data-shown] > div")) : null,
      notice: rect(document.querySelector("[data-privacy-notice='bar']")),
      bar: bar && getComputedStyle(bar).visibility === "visible" ? rect(bar) : null,
      window: document.documentElement.clientWidth,
    };
  });
}

/** The drawn code: its path and the name the image is read by. */
async function code(page: Page) {
  const image = aside(page).locator("svg[role=img]");
  return { name: (await image.getAttribute("aria-label")) ?? "", d: (await image.locator("path").getAttribute("d")) ?? "" };
}

const overlap = (a: Rect, b: Rect) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

async function toEnd(page: Page) {
  await page.evaluate(async () => {
    // Step down, so the dock and the compact bar see the hero go by, then rest at the very end.
    for (let y = 0; y < document.documentElement.scrollHeight; y += 600) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    window.scrollTo(0, document.documentElement.scrollHeight);
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
}

test.describe("on computers (desktop)", () => {
  test.skip(({ isMobile }) => isMobile, "computer widths, with a mouse");

  test("A.1 a column page: the box stands fixed beside the column, below the compact bar, with the page's own /p address", async ({ page, context, baseURL }) => {
    const origin = new URL(baseURL ?? "http://localhost:3100").origin;
    const foreign: string[] = [];
    page.on("request", (request) => {
      if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== origin) foreign.push(request.url());
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(COLUMN.path);
    await expect(box(page, "de")).toBeVisible();
    await expect(box(page, "de")).toHaveAttribute("data-desktop-qr", "column");
    const at = await layout(page);
    expect(at.position).toBe("fixed");
    expect((at.aside?.left ?? 0) - (at.main?.right ?? Infinity)).toBeGreaterThanOrEqual(16);
    expect(at.aside?.top ?? 0).toBeGreaterThanOrEqual(96);

    // The name holds the address; the code holds it too, without the marker (examples are never counted).
    const drawn = await code(page);
    expect(drawn.name).toBe(de.creator.desktopQr.label.replace("{address}", `${new URL(origin).host}${COLUMN.path}`));
    expect(drawn.name.endsWith(COLUMN.path)).toBe(true);
    expect(drawn.d).toBe(qrModules(`${origin}${COLUMN.path}`).path);
    expect(await page.content()).not.toContain("src=qr");

    // Past the hero the compact bar comes; the box stays below it.
    await page.evaluate(() => window.scrollTo(0, 2000));
    await expect(page.locator("section.poster-bar")).toBeVisible();
    const scrolled = await layout(page);
    expect(scrolled.bar).not.toBeNull();
    expect(scrolled.aside && scrolled.bar ? overlap(scrolled.aside, scrolled.bar) : -1).toBe(0);
    expect(scrolled.aside?.top).toBe(at.aside?.top);

    await page.waitForLoadState("networkidle");
    expect(foreign).toEqual([]);
    expect(await context.cookies()).toEqual([]);
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(await axe(page)).toEqual([]);
    await shot(page, "column-de-1440");
  });

  test("A.2 Arabic: the box stands on the left, its words right-aligned, the code never mirrored", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(COLUMN_AR.path);
    await expect(box(page, "ar")).toBeVisible();
    const at = await layout(page);
    expect(at.position).toBe("fixed");
    expect((at.main?.left ?? 0) - (at.aside?.right ?? Infinity)).toBeGreaterThanOrEqual(16);
    const words = await aside(page).evaluate((element) => {
      const card = element.firstElementChild as HTMLElement;
      const title = element.querySelector<HTMLElement>("#desktop_qr_title");
      const svg = element.querySelector("svg");
      const style = getComputedStyle(card);
      const content = card.getBoundingClientRect().right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
      return {
        direction: getComputedStyle(element).direction,
        lang: element.getAttribute("lang"),
        align: title ? getComputedStyle(title).textAlign : null,
        gap: title ? Math.abs(content - title.getBoundingClientRect().right) : Infinity,
        transform: svg ? getComputedStyle(svg).transform : null,
        parentTransform: svg?.parentElement ? getComputedStyle(svg.parentElement).transform : null,
      };
    });
    expect(words).toMatchObject({ direction: "rtl", lang: "ar", align: "start", transform: "none", parentTransform: "none" });
    expect(words.gap).toBeLessThanOrEqual(1);
    expect(await axe(page)).toEqual([]);
    await shot(page, "column-ar-1440");
  });

  test("A.3 a column page shows the box from 1024 px wide, not below", async ({ page }) => {
    for (const [width, height, shown] of [
      [1024, 800, true],
      [1280, 800, true],
      [1920, 1080, true],
      [1000, 800, false],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto(COLUMN.path);
      if (shown) await expect(box(page, "de"), `${String(width)}×${String(height)}`).toBeVisible();
      else {
        await expect(aside(page), `${String(width)}×${String(height)}`).toBeHidden();
        await expect(box(page, "de")).toHaveCount(0);
      }
    }
  });

  test("A.4 a wide-canvas page (Werkbogen): at the page's end below 2xl, beside the canvas from 2xl; its project pages too", async ({ page, baseURL }) => {
    const origin = new URL(baseURL ?? "http://localhost:3100").origin;
    for (const width of [1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(WORK.path);
      await toEnd(page);
      await expect(box(page, "de")).toBeVisible();
      const at = await layout(page);
      expect(at.fit, String(width)).toBe("work");
      expect(at.position, String(width)).toBe("static");
      expect(at.aside?.top ?? 0, String(width)).toBeGreaterThanOrEqual((at.main?.bottom ?? Infinity) - 0.5);
      expect(at.aside?.top ?? 0, String(width)).toBeGreaterThanOrEqual((at.footer ?? Infinity) - 0.5);
      // The card centred in the band, which spans the window.
      expect(Math.abs((at.card?.left ?? 0) + (at.card?.width ?? 0) / 2 - at.window / 2), String(width)).toBeLessThanOrEqual(1);
      // Linkyo's dock is shown at the end, and the card keeps clear of it (the band's foot is the renderer's pb-24).
      expect(at.dock, String(width)).not.toBeNull();
      expect(at.card && at.dock ? overlap(at.card, at.dock) : -1, String(width)).toBe(0);
      await shot(page, `work-end-${String(width)}`);
    }
    for (const width of [1536, 1920]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(WORK.path);
      await expect(box(page, "de")).toBeVisible();
      const at = await layout(page);
      expect(at.position, String(width)).toBe("fixed");
      expect((at.aside?.left ?? 0) - (at.main?.right ?? Infinity), String(width)).toBeGreaterThanOrEqual(16);
      await shot(page, `work-beside-${String(width)}`);
    }
    expect((await code(page)).d).toBe(qrModules(`${origin}${WORK.path}`).path);

    // Its first project: the project's own address, in the flow at 1440, fixed at 1920.
    const href = await page.locator(`main a[href^="${WORK.path}/"]`).first().getAttribute("href");
    expect(href).toMatch(new RegExp(`^${WORK.path}/[a-z0-9-]+$`));
    const project = href ?? "";
    for (const [width, position] of [
      [1440, "static"],
      [1920, "fixed"],
    ] as const) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(project);
      if (position === "static") await toEnd(page);
      await expect(box(page, "de")).toBeVisible();
      const at = await layout(page);
      expect(at.fit, `${project} ${String(width)}`).toBe("work");
      expect(at.position, `${project} ${String(width)}`).toBe(position);
      const drawn = await code(page);
      expect(drawn.name.endsWith(project), drawn.name).toBe(true);
      expect(drawn.d).toBe(qrModules(`${origin}${project}`).path);
    }
  });

  test("A.4b at the end of a page with videos, the card stays clear of the privacy bar and of Linkyo's dock under it", async ({ page }) => {
    // Arjun's Folio page (a `work` page) asks about its videos: the bar stands on the dock at the page's end, and the
    // band grows by the bar. Elijah's page has no dock (noClaim): the bar alone sits at the window's foot.
    for (const { path, dock } of [
      { path: "/en/p/arjun-mehta", dock: true },
      { path: "/en/p/elijahbuchan", dock: false },
    ]) {
      for (const width of [1024, 1440]) {
        const label = `${path} ${String(width)}`;
        await page.setViewportSize({ width, height: 900 });
        await page.goto(path);
        await toEnd(page);
        await expect(page.locator("[data-privacy-notice='bar']"), label).toBeVisible();
        await expect(box(page, "en")).toBeVisible();
        const at = await layout(page);
        expect(at.fit, label).toBe("work");
        expect(at.position, label).toBe("static");
        expect(at.notice, label).not.toBeNull();
        expect(at.dock === null, label).toBe(!dock);
        // The card ends above the bar, and above the dock where there is one.
        expect(at.card && at.notice ? overlap(at.card, at.notice) : -1, label).toBe(0);
        if (at.dock) expect(at.card ? overlap(at.card, at.dock) : -1, label).toBe(0);
        expect(at.card?.bottom ?? Infinity, label).toBeLessThanOrEqual(at.notice?.top ?? 0);
        await shot(page, `work-end-privacy-${path.split("/").at(-1) ?? ""}-${String(width)}`);
      }
    }
  });

  test("A.5 Laufbahn and Leuchttisch: at the page's end at every width, never fixed", async ({ page }) => {
    for (const { path, template } of FULL) {
      for (const width of [1440, 1920]) {
        await page.setViewportSize({ width, height: 1000 });
        await page.goto(path);
        await toEnd(page);
        await expect(aside(page), `${template} ${String(width)}`).toBeVisible();
        const at = await layout(page);
        expect(at.fit, `${template} ${String(width)}`).toBe("full");
        expect(at.position, `${template} ${String(width)}`).toBe("static");
        expect(at.aside?.top ?? 0, `${template} ${String(width)}`).toBeGreaterThanOrEqual((at.footer ?? Infinity) - 0.5);
        // Named by its title, in the page's language.
        const lang = (await aside(page).getAttribute("lang")) as Locale;
        await expect(box(page, lang)).toBeVisible();
        await shot(page, `full-${template}-${String(width)}`);
      }
    }
  });

  test("A.7 a touch screen at a computer's width never shows the box", async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL: baseURL ?? "http://localhost:3100", viewport: { width: 1366, height: 1024 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    try {
      for (const path of [COLUMN.path, WORK.path]) {
        await page.goto(path);
        // The context is what the test says it is: its primary pointer is coarse.
        expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
        await toEnd(page);
        await expect(aside(page), path).toBeHidden();
        await expect(box(page, "de"), path).toHaveCount(0);
      }
    } finally {
      await context.close();
    }
  });

  test("A.8 a short window hides the fixed box; print hides every box and leaves no band", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 470 });
    await page.goto(COLUMN.path);
    expect(await layout(page)).toMatchObject({ position: "fixed", visibility: "hidden" });
    await expect(box(page, "de")).toHaveCount(0);
    await page.setViewportSize({ width: 1920, height: 470 });
    await page.goto(WORK.path);
    expect(await layout(page)).toMatchObject({ position: "fixed", visibility: "hidden" });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ media: "print" });
    for (const path of [COLUMN.path, WORK.path]) {
      await page.goto(path);
      expect((await layout(page)).display, path).toBe("none");
    }
  });

  test("A.9 with reduced motion the box neither moves nor fades (it never does)", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const reducedMotion of ["reduce", "no-preference"] as const) {
      await page.emulateMedia({ reducedMotion });
      await page.goto(COLUMN.path);
      await expect(box(page, "de")).toBeVisible();
      const motion = await aside(page).evaluate((element) => [element, ...element.querySelectorAll("*")].map((part) => `${getComputedStyle(part).transitionDuration} ${getComputedStyle(part).animationName}`));
      expect(new Set(motion), reducedMotion).toEqual(new Set(["0s none"]));
    }
  });

  test("A.10 while the privacy settings are open the box steps away; nothing of it lies over the sheet", async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 640 });
    await page.goto("/en/p/elijahbuchan");
    await expect(box(page, "en")).toBeVisible();
    const before = await layout(page);
    expect(before.position).toBe("fixed");
    // The privacy bar comes near the videos (focus-not-obscured-app.spec.ts).
    await page.locator('[data-block="video-Yc-m9HyoNEg"]').evaluate((element) => {
      window.scrollTo(0, Math.round(element.getBoundingClientRect().top + window.scrollY - 200));
    });
    const notice = page.getByRole("region", { name: en.creator.privacyLabel });
    await expect(page.locator("[data-privacy-notice='bar']")).toBeVisible();
    await notice.getByRole("button", { name: en.creator.privacyManage }).click();
    const sheet = page.locator("[data-privacy-notice='settings']");
    await expect(sheet).toBeVisible();
    await expect.poll(async () => (await layout(page)).visibility).toBe("hidden");
    await expect(box(page, "en")).toHaveCount(0);

    // Where the sheet reaches into the box's place, that place is the sheet's: nothing paints over it.
    const former = before.aside;
    expect(former).not.toBeNull();
    const hit = await sheet.evaluate((element, place) => {
      if (!place) return null;
      const sheetBox = element.getBoundingClientRect();
      const top = Math.max(sheetBox.top, place.top);
      const bottom = Math.min(sheetBox.bottom, place.bottom);
      if (bottom <= top) return { covered: false, inside: true };
      const x = place.left + place.width / 2;
      const y = place.top + place.height / 2 >= top ? place.top + place.height / 2 : (top + bottom) / 2;
      const found = document.elementFromPoint(x, y);
      return { covered: true, inside: found ? element.contains(found) : false };
    }, former);
    expect(hit).toEqual({ covered: true, inside: true });
    expect(await axe(page)).toEqual([]);

    // Back to the bar: the box is there again.
    await sheet.getByRole("button", { name: en.creator.privacyBack }).click();
    await expect(page.locator("[data-privacy-notice='bar']")).toBeVisible();
    await expect(box(page, "en")).toBeVisible();
    expect((await layout(page)).visibility).toBe("visible");
  });
});

test.describe("on phones (mobile)", () => {
  test.skip(({ isMobile }) => !isMobile, "a phone");

  test("A.6 no page shows the box, and none names it", async ({ page }) => {
    for (const path of [COLUMN.path, COLUMN_AR.path, WORK.path, ...FULL.map((entry) => entry.path)]) {
      await page.goto(path);
      await toEnd(page);
      // The markup is in the page (it is decided in CSS, with no script), but nothing of it is shown or read out.
      await expect(aside(page), path).toHaveCount(1);
      await expect(aside(page), path).toBeHidden();
      for (const locale of ["de", "en", "ar"] as const) await expect(box(page, locale), path).toHaveCount(0);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// The dashboard (demo): Settings › Sichtbarkeit's switch and preview, and ⌘K.

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;
const heading = (page: Page) => page.locator("#main h1").first();

async function signedIn(page: Page, locale: Locale) {
  const name = `dq-${unique()}`;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  await page.getByRole("button", { name: MESSAGES[locale].app.welcome.skip }).click();
  await page.waitForURL(`**/${locale}/app`);
  await expect(heading(page)).toBeVisible();
  return MESSAGES[locale];
}

/** The page's visibility settings as the demo store saved them. */
const stored = (page: Page) =>
  page.evaluate((key) => {
    const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as { session: { accountId: string }; sites: Record<string, { page: { profile: { visibility?: Record<string, unknown> } } }> };
    return db.sites[db.session.accountId]?.page.profile.visibility ?? null;
  }, STORAGE_KEY);

/**
 * Undo or redo, one step of the page's history. Settings panes have no toolbar buttons for it (the editor screens do):
 * ⌘Z and ⇧⌘Z, as visibility-app.spec.ts takes back the pause.
 */
async function step(page: Page, which: "undo" | "redo") {
  await page.locator("body").click({ position: { x: 1, y: 1 } });
  await page.keyboard.press(which === "undo" ? "ControlOrMeta+z" : "ControlOrMeta+Shift+z");
}

test.describe("Settings › Sichtbarkeit: the QR code on computers (demo)", () => {
  for (const locale of ["de", "ar"] as const) {
    test(`A.11 ${locale}: the group, its switch on by default, the preview in the page's look, undo and redo, axe light and dark`, async ({ page, isMobile, baseURL }) => {
      test.setTimeout(120_000);
      const origin = new URL(baseURL ?? "http://localhost:3100").origin;
      if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
      const m = await signedIn(page, locale);
      const v = m.app.visibility;
      await page.goto(`/${locale}/app/settings/visibility`);
      await expect(heading(page)).toHaveText(v.title);

      const group = page.locator("#visibility-computers");
      await expect(group).toHaveText(v.groups.computers);
      const toggle = page.locator("#visibility-desktop-qr");
      await expect(toggle).toHaveAttribute("role", "switch");
      await expect(toggle).toHaveAttribute("aria-checked", "true");
      await expect(page.getByText(v.desktopQrNote.demo)).toBeVisible();
      expect(await stored(page)).toBeNull();

      // The preview draws the box in the page's look; a demo account's code leads to Linkyo's start page.
      const preview = page.locator("[data-desktop-qr-preview]");
      await expect(preview).toBeVisible();
      await expect(preview.locator("svg[role=img] path")).toHaveAttribute("d", qrModules(`${origin}/${locale}`).path);
      await expect(preview).toHaveAttribute("lang", locale);
      await expect(preview).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
      await expect(preview).toContainText(m.creator.desktopQr.title);

      // Arabic is mirrored: the switch at the inline end, on the left of its words.
      await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
      const row = await toggle.evaluate((element) => {
        const label = element.closest("li")?.querySelector("label")?.getBoundingClientRect();
        const own = element.getBoundingClientRect();
        return { switchLeft: own.left, switchRight: own.right, labelLeft: label?.left ?? 0, labelRight: label?.right ?? 0 };
      });
      if (locale === "ar") expect(row.switchRight).toBeLessThanOrEqual(row.labelLeft);
      else expect(row.switchLeft).toBeGreaterThanOrEqual(row.labelRight);

      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
        expect(await axe(page), `${locale} ${scheme} on`).toEqual([]);
      }
      await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
      await preview.scrollIntoViewIfNeeded();
      await shot(page, `pane-${locale}`);

      // Paused, the page shows no code at all: the preview says so instead of drawing the box, as the search preview
      // does; unpaused, the box is back.
      const pause = page.getByRole("switch", { name: v.pause });
      await pause.click();
      await expect(pause).toBeChecked();
      await expect(toggle).toHaveAttribute("aria-checked", "true");
      await expect(page.getByText(v.previewDesktopQrPaused)).toBeVisible();
      // The group's footer keeps the demo's note (a demo account has no public page, so that note comes first).
      await expect(page.getByText(v.desktopQrNote.demo)).toBeVisible();
      await expect(preview).toHaveCount(0);
      await pause.click();
      await expect(pause).not.toBeChecked();
      await expect.poll(() => stored(page)).toBeNull();
      await expect(preview).toBeVisible();
      await expect(page.getByText(v.previewDesktopQrPaused)).toHaveCount(0);

      // Off: stored as false (only false is ever stored), the preview says so; one undo step brings it back.
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-checked", "false");
      await expect.poll(() => stored(page)).toEqual({ desktopQr: false });
      await expect(page.getByText(v.previewDesktopQrOff)).toBeVisible();
      await expect(preview).toHaveCount(0);
      expect(await axe(page), `${locale} off`).toEqual([]);

      await step(page, "undo");
      await expect(toggle).toHaveAttribute("aria-checked", "true");
      await expect.poll(() => stored(page)).toBeNull();
      await expect(preview).toBeVisible();
      await step(page, "redo");
      await expect(toggle).toHaveAttribute("aria-checked", "false");
      await expect.poll(() => stored(page)).toEqual({ desktopQr: false });

      // Kept over a reload, and on again leaves nothing stored.
      await page.reload();
      await expect(page.locator("#visibility-desktop-qr")).toHaveAttribute("aria-checked", "false");
      await page.locator("#visibility-desktop-qr").click();
      await expect.poll(() => stored(page)).toBeNull();
    });
  }

  test("A.12 ⌘K: typing “QR” offers the Visibility screen", async ({ page }) => {
    const m = await signedIn(page, "de");
    await page.keyboard.press("ControlOrMeta+k");
    const combobox = page.getByRole("combobox", { name: m.app.palette.label });
    await expect(combobox).toBeFocused();
    await combobox.fill("QR");
    const option = page.getByRole("option", { name: m.app.settings.panes.visibility, exact: true });
    await expect(option).toBeVisible();
    await option.click();
    await page.waitForURL("**/de/app/settings/visibility");
    await expect(heading(page)).toHaveText(m.app.visibility.title);
  });
});
