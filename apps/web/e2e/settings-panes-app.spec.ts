import AxeBuilder from "@axe-core/playwright";
import { expect as baseExpect, test as base, type Locator, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";
import { createRealAccount, expect, realEnabled, signIn, test, uniqueName } from "./real";

/**
 * Settings, once: the section panel, the palette and the list on the screen show the same panes in the same order, with
 * "Veröffentlichen" as a pane of its own (ADR 0098), and on a laptop the list leaves out what the panel or the rail
 * already shows. The demo cases run in a demo build; the `@real` case, at the end, needs the local Supabase stack and
 * NEXT_PUBLIC_MANUAL_PUBLISHING=1 in the build. And the page's import from a file, whose reader loads with the file.
 */

const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;
const STORAGE_KEY = "linkyo.demo.v1";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
/** The one order (`SETTINGS_PANES`, features/app/routes.ts). */
const PANES = ["plan", "address", "domain", "legal", "visibility", "publishing", "versions", "assistants", "account"] as const;
const LAPTOP = { width: 1440, height: 900 } as const;

/** What the iPhone app's document-start script does (e2e/app-mode-app.spec.ts). */
const APP_SCRIPT = `(() => {
  const mark = () => { document.documentElement.dataset.app = "ios"; };
  if (document.documentElement) mark();
  else new MutationObserver((_, observer) => { if (document.documentElement) { mark(); observer.disconnect(); } }).observe(document, { childList: true });
  window.linkyoApp = { platform: "ios", version: "1.0", bridge: 1 };
  window.webkit = { messageHandlers: { linkyo: { postMessage: () => undefined } } };
})();`;

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;
const heading = (page: Page) => page.locator("#main h1").first();
const panel = (page: Page) => page.locator("#nav-panel");
/** The screen's own links: the live page beside it has some too. */
const links = (page: Page) => page.locator("#main [data-screen-column] a[href]");

/** The pane a Settings address names ("/de/app/settings/plan" → "plan"). */
const paneOf = (href: string | null) => /\/app\/settings\/([a-z]+)$/.exec(href ?? "")?.[1] ?? null;
/** The addresses of the links that are drawn, in the order they stand in. */
const hrefs = (some: Locator) =>
  some.evaluateAll((all) => all.filter((link) => link.checkVisibility({ visibilityProperty: true })).map((link) => new URL((link as HTMLAnchorElement).href).pathname));
const panesIn = async (some: Locator) => (await hrefs(some)).map(paneOf).filter((pane) => pane !== null);
const listed = (page: Page) => panesIn(links(page));

async function signedIn(page: Page, locale: Locale = "de") {
  const name = `sp-${unique()}`;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  await page.getByRole("button", { name: MESSAGES[locale].app.welcome.skip }).click();
  await page.waitForURL(`**/${locale}/app`);
  await baseExpect(heading(page)).toBeVisible();
  return MESSAGES[locale];
}

/** Changes the signed-in demo account's stored site, then opens Settings with it. */
async function settingsWith(page: Page, locale: Locale, change: { legal?: boolean; visibility?: Record<string, unknown> | null } = {}) {
  await page.evaluate(
    ([key, { legal, visibility }]) => {
      const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as { session: { accountId: string }; sites: Record<string, { legal: Record<string, string>; page: { profile: Record<string, unknown> } }> };
      const site = db.sites[db.session.accountId];
      if (!site) throw new Error("no site");
      if (legal !== undefined) site.legal = legal ? { name: "Mila Berg", address: "Musterstraße 1, 10115 Berlin", email: "mila@example.com", phone: "" } : { name: "", address: "", email: "", phone: "" };
      if (visibility !== undefined) site.page.profile.visibility = visibility ?? undefined;
      window.localStorage.setItem(key, JSON.stringify(db));
    },
    [STORAGE_KEY, change] as const,
  );
  await page.goto(`/${locale}/app/settings`);
  await baseExpect(heading(page)).toHaveText(MESSAGES[locale].app.settings.title);
}

/** The palette's places, as their names stand in it. */
async function paletteScreens(page: Page, locale: Locale): Promise<string[]> {
  const words = MESSAGES[locale].app.palette;
  await page.keyboard.press("ControlOrMeta+k");
  await baseExpect(page.getByRole("combobox", { name: words.label })).toBeFocused();
  const names = await page.getByRole("group", { name: words.groups.screens }).getByRole("option").allInnerTexts();
  await page.keyboard.press("Escape");
  await baseExpect(page.getByRole("dialog", { name: words.label })).toHaveCount(0);
  return names.map((name) => name.trim());
}

async function axe(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().filter((animation) => animation instanceof CSSTransition).map((animation) => animation.finished.catch(() => undefined))));
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`);
}

/**
 * The groups of the list as they are drawn: how many rows each has, and whether its first drawn row carries a hairline
 * (it would stand alone at the group's top edge).
 */
const groupsDrawn = (page: Page) =>
  page.locator("#main [data-screen-column] ul[role=list]").evaluateAll((lists) =>
    lists
      .filter((list) => list.checkVisibility())
      .map((list) => {
        const rows = [...list.children].filter((row) => row.checkVisibility());
        const first = rows[0];
        const line = first ? getComputedStyle(first, "::before") : null;
        return { rows: rows.length, loneLine: line !== null && line.content !== "none" && parseFloat(line.borderTopWidth) > 0 };
      }),
  );

base.describe("Settings' panes: one order, no row twice (demo)", () => {
  base.skip(realEnabled, "Runs on the demo build: it signs in with the demo code.");

  for (const locale of ["de", "en", "ar"] as const) {
    base(`${locale}: the list, the palette and the section panel show the panes in one order`, async ({ page, isMobile }) => {
      const m = await signedIn(page, locale);
      const names = PANES.map((pane) => m.app.settings.panes[pane]);
      await settingsWith(page, locale, { legal: true });
      if (!isMobile) {
        baseExpect(await panel(page).getByRole("link").allInnerTexts()).toEqual(names);
        baseExpect(await panesIn(panel(page).getByRole("link"))).toEqual([...PANES]);
        // Folded, the panel is gone and the list has them all.
        await page.getByRole("button", { name: m.app.nav.panel }).click();
        await baseExpect(panel(page)).toBeHidden();
      }
      baseExpect(await listed(page)).toEqual([...PANES]);
      const screens = await paletteScreens(page, locale);
      baseExpect(screens.filter((name) => names.includes(name))).toEqual(names);
    });
  }

  base("on a laptop no row repeats what the panel or the rail shows; folded, the panes' rows are back", async ({ page, isMobile }) => {
    base.skip(isMobile, "phones have neither panel nor rail");
    await signedIn(page, "de");
    await settingsWith(page, "de", { legal: true });
    // Help is the one address both have: the rail's "?" is a glyph, the row says what it is.
    const beside = async () => [...(await hrefs(panel(page).getByRole("link"))), ...(await hrefs(page.locator("[data-nav] a[href]")))].filter((href) => href !== "/de/hilfe");
    const rows = () => hrefs(links(page));
    baseExpect(await beside()).toEqual(baseExpect.arrayContaining(["/de/app/settings/plan", "/de/app/settings/account", "/de/app/media-kit", "/de/app/invite"]));
    const twice = new Set(await beside());
    baseExpect((await rows()).filter((href) => twice.has(href))).toEqual([]);
    baseExpect(await listed(page)).toEqual([]);
    const open = await groupsDrawn(page);
    baseExpect(open.length).toBeGreaterThanOrEqual(4);
    baseExpect(open.filter((group) => group.rows === 0 || group.loneLine)).toEqual([]);

    // Folded: the panes' rows come back; what the rail shows either way does not.
    await page.getByRole("button", { name: de.app.nav.panel }).click();
    await baseExpect(panel(page)).toBeHidden();
    baseExpect(await listed(page)).toEqual([...PANES]);
    baseExpect((await rows()).filter((href) => href === "/de/app/media-kit" || href === "/de/app/invite" || href === "/de/admin")).toEqual([]);
    baseExpect((await groupsDrawn(page)).filter((group) => group.rows === 0 || group.loneLine)).toEqual([]);

    // Remembered: the same after a reload, from the first paint on.
    await page.reload();
    await baseExpect(heading(page)).toBeVisible();
    baseExpect(await listed(page)).toEqual([...PANES]);
  });

  base("a row that says what the panel cannot stays: a legal notice with gaps, a paused page, one hidden from search", async ({ page, isMobile }) => {
    base.skip(isMobile, "phones show every row anyway");
    const m = await signedIn(page, "de");
    await settingsWith(page, "de", { legal: false });
    baseExpect(await listed(page)).toEqual(["legal"]);
    for (const [visibility, state] of [
      [{ paused: true }, m.app.visibility.state.paused],
      [{ search: false }, m.app.visibility.state.hidden],
    ] as const) {
      await settingsWith(page, "de", { legal: true, visibility });
      baseExpect(await listed(page), state).toEqual(["visibility"]);
      await baseExpect(page.locator("#main").getByRole("link", { name: new RegExp(`^${m.app.settings.rows.visibility}`) })).toContainText(state);
    }
    await settingsWith(page, "de", { visibility: null });
    baseExpect(await listed(page)).toEqual([]);
  });

  base("the iPhone app has no panel and no rail: every row stays, at every width", async ({ page }) => {
    await page.addInitScript(APP_SCRIPT);
    await signedIn(page, "de");
    for (const size of [{ width: 390, height: 844 }, { width: 834, height: 1112 }, LAPTOP]) {
      await page.setViewportSize(size);
      await settingsWith(page, "de", { legal: true });
      await baseExpect(panel(page)).toBeHidden();
      baseExpect(await listed(page), String(size.width)).toEqual([...PANES]);
      const all = await hrefs(links(page));
      baseExpect(all, String(size.width)).toEqual(baseExpect.arrayContaining(["/de/app/media-kit", "/de/app/invite"]));
    }
  });

  for (const locale of ["de", "ar"] as const) {
    base(`${locale}: the row says how changes go public, and its pane has the switch alone`, async ({ page, isMobile }) => {
      const m = await signedIn(page, locale);
      const words = m.app.publishing.setting;
      await page.goto(`/${locale}/app/settings`);
      const row = page.locator(`#main a[href="/${locale}/app/settings/publishing"]`);
      // A new account publishes by hand (ADR 0098).
      await baseExpect(row).toContainText(words.stateOn);
      if (isMobile) await row.click();
      else await panel(page).getByRole("link", { name: m.app.settings.panes.publishing, exact: true }).click();
      await page.waitForURL(`**/${locale}/app/settings/publishing`);
      await baseExpect(heading(page)).toHaveText(m.app.settings.panes.publishing);
      await baseExpect(page).toHaveTitle(new RegExp(`^${m.app.settings.panes.publishing} · `));
      await baseExpect(page.locator("#main").getByRole("switch")).toHaveCount(1);
      // The title says it already: no second heading over the switch, and no note that it cannot be used.
      await baseExpect(page.locator("#main [data-screen-column] h2")).toHaveCount(0);
      await baseExpect(page.getByText(words.unavailable)).toHaveCount(0);
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
        baseExpect(await axe(page), scheme).toEqual([]);
      }

      const manual = page.locator("#manual-publishing");
      await baseExpect(manual).toHaveAttribute("aria-checked", "true");
      await manual.click();
      await baseExpect(manual).toHaveAttribute("aria-checked", "false");
      await page.goto(`/${locale}/app/settings`);
      await baseExpect(row).toContainText(words.stateOff);
    });
  }
});

base.describe("a page from a file (demo)", () => {
  base.skip(realEnabled, "Runs on the demo build: it signs in with the demo code.");

  const words = de.app.settings;
  const file = (name: string, body: string) => ({ name, mimeType: "application/json", buffer: Buffer.from(body) });
  /** The signed-in account's stored page, as an export has it. */
  const stored = (page: Page) =>
    page.evaluate((key) => {
      const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as { session: { accountId: string }; sites: Record<string, { page: { profile: { displayName: string; username: string }; blocks: unknown[] }; theme: unknown }> };
      const site = db.sites[db.session.accountId];
      if (!site) throw new Error("no site");
      return { page: site.page, theme: site.theme };
    }, STORAGE_KEY);
  async function choose(page: Page, picked: ReturnType<typeof file>) {
    const chooser = page.waitForEvent("filechooser");
    await page.locator("#main").getByRole("button", { name: words.import, exact: true }).click();
    await (await chooser).setFiles(picked);
  }

  base("asks first, replaces the page, and Rückgängig brings the old one back", async ({ page }) => {
    await signedIn(page, "de");
    await settingsWith(page, "de");
    const mine = await stored(page);
    const other = { ...mine, page: { ...mine.page, profile: { ...mine.page.profile, displayName: "Aus der Datei" }, blocks: [{ id: "l-file", type: "link", title: "Aus der Datei", url: "https://example.com", visible: true, highlight: false }] } };

    await choose(page, file("andere.json", '{"page":7}'));
    await baseExpect(page.getByText(words.importInvalid, { exact: true }).first()).toBeVisible();
    baseExpect(await stored(page)).toEqual(mine);

    await choose(page, file("linkyo-export.json", JSON.stringify({ site: other })));
    const dialog = page.getByRole("alertdialog", { name: words.importTitle });
    await baseExpect(dialog).toContainText("Aus der Datei");
    await dialog.getByRole("button", { name: words.importConfirm }).click();
    await baseExpect(page.getByText(words.imported, { exact: true }).first()).toBeVisible();
    await baseExpect.poll(async () => (await stored(page)).page.profile).toMatchObject({ displayName: "Aus der Datei", username: mine.page.profile.username });
    await page.getByText(words.undo, { exact: true }).click();
    await baseExpect.poll(async () => (await stored(page)).page.profile.displayName).toBe(mine.page.profile.displayName);
  });

  base("the part that reads it was refused: a sentence says so, nothing changed, and the next try works", async ({ page }) => {
    await signedIn(page, "de");
    await settingsWith(page, "de");
    await page.waitForLoadState("networkidle");
    const mine = await stored(page);
    const picked = file("linkyo-export.json", JSON.stringify({ site: mine }));
    let refused = 0;
    await page.route("**/_next/static/chunks/*.js", (route) => {
      refused += 1;
      return route.abort();
    });
    await choose(page, picked);
    await baseExpect(page.getByText(de.app.invite.sheet.errors.serverError, { exact: true }).first()).toBeVisible();
    baseExpect(refused).toBeGreaterThan(0);
    await baseExpect(page.getByRole("alertdialog")).toHaveCount(0);
    baseExpect(await stored(page)).toEqual(mine);
    await page.unroute("**/_next/static/chunks/*.js");
    await choose(page, picked);
    await baseExpect(page.getByRole("alertdialog", { name: words.importTitle })).toBeVisible();
  });
});

test.describe("Settings' panes where the database cannot publish by hand @real", () => {
  test.skip(!realEnabled || process.env.E2E_STUB === "1", "Needs the local Supabase stack and NEXT_PUBLIC_MANUAL_PUBLISHING=1 (E2E_SUPABASE=1).");

  test("none of the three lists has Veröffentlichen, and its typed address says why @real", async ({ page, isMobile }) => {
    const words = de.app.publishing.setting;
    const name = de.app.settings.panes.publishing;
    const rest = PANES.filter((pane) => pane !== "publishing");
    const { username, email } = uniqueName("sp-none");
    await createRealAccount({ email, username, locale: "de", onboarded: true });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(() => window.localStorage.setItem("linkyo.navPanel", "open"));

    // The database as it is: the pane is there (so the rest of this test cannot pass on an empty screen).
    await signIn(page, email, "/de/app/settings");
    await expect(heading(page)).toHaveText(de.app.settings.title);
    await expect(page.locator('#main a[href="/de/app/settings/publishing"]')).toContainText(words.stateOff);
    expect(await paletteScreens(page, "de")).toContain(name);

    // The database before the migration: it knows no `site_releases`, so the row is read again without them.
    let refused = 0;
    await page.route(
      (url) => url.pathname.endsWith("/rest/v1/sites") && (url.searchParams.get("select") ?? "").includes("site_releases"),
      (route) => {
        refused += 1;
        return route.fulfill({ status: 400, headers: { "access-control-allow-origin": "*" }, json: { code: "PGRST200", details: null, hint: null, message: "Could not find a relationship between 'sites' and 'site_releases' in the schema cache" } });
      },
    );
    await page.reload();
    await expect(heading(page)).toHaveText(de.app.settings.title);
    expect(refused).toBeGreaterThan(0);
    await expect(page.locator('a[href="/de/app/settings/publishing"]')).toHaveCount(0);
    if (isMobile) expect(await listed(page)).toEqual(rest);
    else expect(await panesIn(panel(page).getByRole("link"))).toEqual(rest);
    const screens = await paletteScreens(page, "de");
    expect(screens).not.toContain(name);
    expect(screens).toContain(de.app.settings.panes.visibility);

    await page.goto("/de/app/settings/publishing");
    await expect(heading(page)).toHaveText(name);
    await expect(page.locator("#main").getByText(words.unavailable)).toBeVisible();
    await expect(page.locator("#main").getByRole("switch")).toHaveCount(0);
    expect(await axe(page)).toEqual([]);
  });
});
