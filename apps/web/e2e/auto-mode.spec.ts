import type { CreatorTemplateId } from "@linkyo/tokens";
import { resolveCreatorTheme, TEMPLATE_IDS } from "@linkyo/tokens/creator";
import { expect, test, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };

import { enterDemoCode } from "./auth";
import { axe, heightFor, settle } from "./matrix";

/**
 * A creator page that is dark in dark mode (D4 item 8, src/features/creator/auto-mode.ts).
 *
 * - Every design it fits, on the sample page: in light mode the light palette, in dark mode the dark one, on every box
 *   that carries a theme (the page, its imprint, the QR code), and no axe finding in either.
 * - Pulse and Laufbahn, whose heads are drawn for one mode, look the same in both.
 * - The switch in the dashboard: only beside "Hell", only for a design it fits, and it is remembered.
 *
 * The booking flow and the pages of real accounts: e2e/creator-live-real.spec.ts.
 */
const SCHEMES = ["light", "dark"] as const;
/** Their heads are drawn for one mode (autoFits). */
const FIXED: readonly CreatorTemplateId[] = ["pulse", "laufbahn"];
const FITTING = TEMPLATE_IDS.filter((template) => !FIXED.includes(template));

const rgb = (hex: string) => `rgb(${[1, 3, 5].map((at) => String(parseInt(hex.slice(at, at + 2), 16))).join(", ")})`;
const ground = (template: CreatorTemplateId, scheme: (typeof SCHEMES)[number]) => rgb(resolveCreatorTheme({ template, mode: scheme }).palette.bg);

/** What the page and every box with a creator theme stand on: their own colour, or the page's where they have none. */
const grounds = (page: Page) =>
  page.evaluate(() => {
    const colour = (element: Element) => getComputedStyle(element).backgroundColor;
    const roots = [...document.querySelectorAll('[style*="--creator-bg:"]')];
    const probe = document.createElement("i");
    return {
      roots: roots.map((root) => {
        root.append(probe);
        probe.style.backgroundColor = "var(--creator-bg)";
        const palette = colour(probe);
        probe.remove();
        return { palette, painted: colour(root) };
      }),
      html: colour(document.documentElement),
      body: colour(document.body),
      scheme: getComputedStyle(document.documentElement).colorScheme,
    };
  });

test("the auto mode is for fifteen designs", () => {
  expect(FITTING).toHaveLength(15);
  for (const template of FITTING) expect(ground(template, "light"), template).not.toBe(ground(template, "dark"));
});

for (const template of FITTING) {
  test(`${template}: light in light mode, dark in dark mode, on every box with a theme, axe 0`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await page.goto(`/de/directions/poster?chrome=0&mode=auto&template=${template}`);
    await page.waitForLoadState("networkidle");
    for (const scheme of SCHEMES) {
      // One document, no reload: the page follows the device while it is open.
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      const state = await grounds(page);
      const expected = ground(template, scheme);
      expect(state.roots.length, "the page is a box with a theme").toBeGreaterThan(0);
      expect(state.roots.map((root) => root.palette), scheme).toEqual(state.roots.map(() => expected));
      expect(state.roots[0]?.painted, scheme).toBe(expected);
      expect(state.html, scheme).toBe(expected);
      // Native parts (scroll bars, the fields of a form) follow too.
      expect(state.scheme).toBe(scheme);
      await settle(page);
      expect(await axe(page), `${template} ${scheme}`).toEqual([]);
    }
  });
}

test("a project's page follows as well", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.goto("/de/directions/poster/work/hafenlicht?chrome=0&mode=auto&template=daylight");
  await page.waitForLoadState("networkidle");
  for (const scheme of SCHEMES) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    const state = await grounds(page);
    expect(state.roots.map((root) => root.palette), scheme).toEqual(state.roots.map(() => ground("daylight", scheme)));
    expect(state.roots[0]?.painted, scheme).toBe(ground("daylight", scheme));
    expect(state.html, scheme).toBe(ground("daylight", scheme));
    await settle(page);
    expect(await axe(page), scheme).toEqual([]);
  }
});

for (const template of FIXED) {
  test(`${template} is the same page in both`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await page.goto(`/de/directions/poster?chrome=0&mode=auto&template=${template}`);
    await page.waitForLoadState("networkidle");
    const { scheme: _light, ...light } = await grounds(page);
    expect(light.roots[0]?.palette).toBe(ground(template, "light"));
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    const { scheme: _dark, ...dark } = await grounds(page);
    expect(dark).toEqual(light);
  });
}

test("a page without it stays as it is in dark mode, and paper is always light", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.goto("/de/directions/poster?chrome=0&template=daylight");
  expect((await grounds(page)).roots[0]?.painted).toBe(ground("daylight", "light"));
  await page.goto("/de/directions/poster?chrome=0&template=daylight&mode=auto");
  expect((await grounds(page)).roots[0]?.painted).toBe(ground("daylight", "dark"));
  await page.emulateMedia({ colorScheme: "dark", media: "print", reducedMotion: "reduce" });
  expect((await grounds(page)).roots[0]?.palette).toBe(ground("daylight", "light"));
});

// The switch, in the demo dashboard: everything lives in this browser's storage.
const MESSAGES = { de, ar } as const;
type Locale = keyof typeof MESSAGES;
const STORAGE_KEY = "linkyo.demo.v1";

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

async function signedIn(page: Page, locale: Locale): Promise<void> {
  const name = `am-${unique()}`;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  await page.getByRole("button", { name: MESSAGES[locale].app.welcome.skip }).click();
  await page.waitForURL(`**/${locale}/app`);
  await expect(page.locator("#main h1").first()).toBeVisible();
}

const storedMode = (page: Page) =>
  page.evaluate((key) => {
    const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as { session: { accountId: string }; sites: Record<string, { theme: { mode?: string } }> };
    return db.sites[db.session.accountId]?.theme.mode;
  }, STORAGE_KEY);

/** Chooses a design by its card, as a creator does: on a laptop past the first two rows after "Show all" (D5). */
async function choose(page: Page, template: CreatorTemplateId): Promise<void> {
  const card = page.locator(`#main label:has(input[name=poster-template][value="${template}"])`);
  if (!(await card.isVisible())) await page.locator("#main fieldset button[aria-expanded=false][aria-controls]").click();
  await card.click();
  await expect(card.locator("input")).toBeChecked();
}

for (const locale of ["de", "ar"] as const) {
  for (const width of [390, 1440]) {
    test(`the switch in the dashboard, ${locale} at ${String(width)} px`, async ({ page }) => {
      test.slow();
      const words = MESSAGES[locale].app.design;
      await page.setViewportSize({ width, height: heightFor(width) });
      await signedIn(page, locale);
      const toggle = page.getByRole("switch", { name: words.auto.label });
      const mode = (name: string) => page.locator("#main").getByRole("radio", { name, exact: true });

      await page.goto(`/${locale}/app/design`);
      await expect(page.locator("#main h1").first()).toBeVisible();
      await choose(page, "daylight");
      await expect(mode(words.modes.light)).toBeChecked();
      await expect(toggle).not.toBeChecked();
      await toggle.click();
      await expect(toggle).toBeChecked();
      await expect(mode(words.modes.light)).toBeChecked();
      await expect.poll(() => storedMode(page)).toBe("auto");
      for (const scheme of SCHEMES) {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
        await settle(page);
        expect(await axe(page), scheme).toEqual([]);
      }

      await page.reload();
      await expect(toggle).toBeChecked();
      await expect(mode(words.modes.light)).toBeChecked();

      // Another background takes the switch away, and light brings it back, off.
      await mode(words.modes.dark).click();
      await expect(mode(words.modes.dark)).toBeChecked();
      await expect(toggle).toHaveCount(0);
      await expect.poll(() => storedMode(page)).toBe("dark");
      await mode(words.modes.light).click();
      await expect(toggle).not.toBeChecked();

      // Another design ends it as well; the two with a head for one mode never offer it, light or not.
      for (const template of FIXED) {
        await toggle.click();
        await expect(toggle).toBeChecked();
        await choose(page, template);
        await expect.poll(() => storedMode(page), template).toBeUndefined();
        await mode(words.modes.light).click();
        await expect(mode(words.modes.light)).toBeChecked();
        await expect(toggle, template).toHaveCount(0);
        await choose(page, "daylight");
        await expect(toggle).not.toBeChecked();
      }
    });
  }
}
