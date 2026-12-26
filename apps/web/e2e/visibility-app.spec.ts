import { randomUUID } from "node:crypto";
import { gzipSync } from "node:zlib";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

import { qrModules } from "../src/lib/qr";
import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";

/**
 * WP4.5 (D-09, W-04, leftovers 1–2): Settings › Sichtbarkeit (pause, search engines, search title and
 * description with live previews), the help entries (the Settings row, the rail's "?", each screen's
 * article), no dead band at 1920 and the Arabic week names at 360. Demo build: everything lives in this
 * browser's storage. The public side of a paused page needs real accounts: the stub block at the end
 * (E2E_STUB=1, as e2e/stub-app.spec.ts), with the QR code of a page on computers on /u pages and in "View my page"
 * (ADR 0101; its demo side is e2e/desktop-qr-app.spec.ts).
 */

const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;
const STORAGE_KEY = "linkyo.demo.v1";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const SHOTS = process.env.WP45_SHOTS ?? "";
// The stub build (real accounts, the Supabase stand-in) runs only the stub blocks at the end; the rest sign in with
// the demo code.
const stubEnabled = process.env.E2E_STUB === "1";

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

const heading = (page: Page) => page.locator("#main h1").first();

async function signedIn(page: Page, locale: Locale = "en") {
  const name = `vs-${unique()}`;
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

/** A page with a photo, a bio and three links (Home is "ready" and shows the week), then a reload. */
async function seed(page: Page) {
  await page.evaluate((key) => {
    const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as { session: { accountId: string }; sites: Record<string, { page: { blocks: unknown[]; profile: Record<string, unknown> } }> };
    const site = db.sites[db.session.accountId];
    if (!site) throw new Error("no site");
    const block = (id: string, extra: Record<string, unknown>) => ({ id, visible: true, highlight: false, ...extra });
    site.page.blocks = [
      block("l-tickets", { type: "link", title: "Tickets", url: "https://example.com/tickets" }),
      block("l-merch", { type: "link", title: "Merch store", url: "https://example.com/merch" }),
      block("l-album", { type: "link", title: "New album", url: "https://example.com/album" }),
    ];
    site.page.profile.bio = "Songs and shows.";
    site.page.profile.avatar = { src: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", alt: "" };
    window.localStorage.setItem(key, JSON.stringify(db));
  }, STORAGE_KEY);
  await page.reload();
  await expect(heading(page)).toBeVisible();
}

/** The page's visibility settings as the demo store saved them. */
const stored = (page: Page) =>
  page.evaluate((key) => {
    const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as { session: { accountId: string }; sites: Record<string, { page: { profile: { visibility?: Record<string, unknown> } } }> };
    return db.sites[db.session.accountId]?.page.profile.visibility ?? null;
  }, STORAGE_KEY);

async function axe(page: Page) {
  // A colour scheme just switched starts colour transitions: axe waits until they ran (LEFTOVERS 23).
  await page.evaluate(() => Promise.all(document.getAnimations().filter((animation) => animation instanceof CSSTransition).map((animation) => animation.finished.catch(() => undefined))));
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`);
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${SHOTS}/${name}-${test.info().project.name}.png` });
}

test.describe("Settings › Visibility (D-09)", () => {
  test.skip(stubEnabled, "Runs on the demo build: it signs in with the demo code.");

  test("pausing, search engines, the texts and their previews, saved as part of the page", async ({ page, isMobile }) => {
    const m = await signedIn(page);
    const v = m.app.visibility;
    await page.goto("/en/app/settings");
    const row = page.locator("#main").getByRole("link", { name: new RegExp(`^${m.app.settings.rows.visibility}`) });
    if (isMobile) {
      await row.click();
    } else {
      // On a laptop the section panel lists the pane; the row stands in the list only while it says what the panel cannot.
      await expect(row).toBeHidden();
      await page.locator("#nav-panel").getByRole("link", { name: m.app.settings.panes.visibility, exact: true }).click();
    }
    await page.waitForURL("**/en/app/settings/visibility");
    await expect(heading(page)).toHaveText(v.title);

    // Defaults: on, shown to search engines, nothing stored.
    const pause = page.getByRole("switch", { name: v.pause });
    const search = page.getByRole("switch", { name: v.search });
    await expect(pause).not.toBeChecked();
    await expect(search).toBeChecked();
    expect(await stored(page)).toBeNull();

    // The page, then the texts, computers and the footer (ADR 0121); the switch for manual publishing (ADR 0098) has a pane of its own.
    expect(await page.locator("#main h2[id^=visibility-]").evaluateAll((titles) => titles.map((title) => title.id))).toEqual(["visibility-page", "visibility-texts", "visibility-computers", "visibility-footer"]);
    await expect(page.locator("#manual-publishing")).toHaveCount(0);

    // The previews show today's defaults: the name and the bio.
    const titlePreview = page.locator("[data-preview-title]");
    // The demo names a new page after its address ("vs-…" becomes "Vs …").
    await expect(titlePreview).toHaveText(/^Vs /);

    // Title and description: the previews follow every key; the page is changed once the field is left.
    const title = page.getByRole("textbox", { name: v.titleLabel });
    await title.fill("Mila Berg – Songs, shows and tickets from Cologne and everywhere else");
    // At most 60 characters.
    await expect(title).toHaveValue("Mila Berg – Songs, shows and tickets from Cologne and everyw");
    await expect(titlePreview).toHaveText("Mila Berg – Songs, shows and tickets from Cologne and everyw");
    const description = page.getByRole("textbox", { name: v.descriptionLabel });
    await description.fill("Concert dates, new songs and the merch store.");
    await expect(page.locator("[data-preview-description]")).toHaveText("Concert dates, new songs and the merch store.");
    await description.blur();
    await expect.poll(() => stored(page)).toEqual({ title: "Mila Berg – Songs, shows and tickets from Cologne and everyw", description: "Concert dates, new songs and the merch store." });

    // Search engines off, then the pause: each saved, the note read out, the Settings row says so.
    await search.click();
    await expect(search).not.toBeChecked();
    await expect(page.getByText(v.previewSearchOff)).toBeVisible();
    await pause.click();
    await expect(pause).toBeChecked();
    await expect(page.getByRole("status").filter({ hasText: v.pausedNote })).toBeVisible();
    await expect.poll(() => stored(page)).toMatchObject({ paused: true, search: false });
    expect(await axe(page)).toEqual([]);

    // Undo takes the pause back (one step), redo brings it again.
    await page.locator("body").click({ position: { x: 1, y: 1 } });
    await page.keyboard.press("ControlOrMeta+z");
    await expect(pause).not.toBeChecked();
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(pause).toBeChecked();

    await page.reload();
    await expect(heading(page)).toHaveText(v.title);
    await expect(page.getByRole("switch", { name: v.pause })).toBeChecked();
    await expect(page.getByRole("textbox", { name: v.titleLabel })).toHaveValue("Mila Berg – Songs, shows and tickets from Cologne and everyw");

    await page.goto("/en/app/settings");
    await expect(page.locator("#main").getByRole("link", { name: new RegExp(`^${m.app.settings.rows.visibility}.*${v.state.paused}`) })).toBeVisible();

    // The owner still sees the page in "View my page", with the note that visitors do not.
    await page.goto("/en/app/preview");
    await expect(page.locator("[data-paused-note]")).toContainText(v.ownPagePaused);
    await expect(page.locator("[data-paused-note]").getByRole("link", { name: v.title })).toHaveAttribute("href", "/en/app/settings/visibility");

    // Unpaused and back to the defaults: nothing is stored any more.
    await page.goto("/en/app/settings/visibility");
    await page.getByRole("switch", { name: v.pause }).click();
    await page.getByRole("switch", { name: v.search }).click();
    await page.getByRole("textbox", { name: v.titleLabel }).fill("");
    await page.getByRole("textbox", { name: v.descriptionLabel }).fill("");
    await page.getByRole("textbox", { name: v.descriptionLabel }).blur();
    await expect.poll(() => stored(page)).toBeNull();
    await page.goto("/en/app/preview");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("[data-paused-note]")).toHaveCount(0);
  });

  for (const locale of ["de", "ar"] as const) {
    test(`${locale}: the pane in its language, mirrored in Arabic, axe light and dark`, async ({ page }) => {
      const m = await signedIn(page, locale);
      await seed(page);
      await page.goto(`/${locale}/app/settings/visibility`);
      await expect(heading(page)).toHaveText(m.app.visibility.title);
      await page.getByRole("textbox", { name: m.app.visibility.titleLabel }).fill(locale === "ar" ? "ميلا بيرغ – أغانٍ وحفلات في برلين وهامبورغ" : "Mila Berg – Songs und Konzerte");
      await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
      // The link card: the picture's title, description and address, then the same under it. An address reads left to
      // right, but its words stand at the title's start, in Arabic at the right.
      const starts = await page.getByRole("figure", { name: m.app.visibility.previewCard }).locator("bdi").evaluateAll(
        (all, rtl) =>
          all.map((text) => {
            const words = document.createRange();
            words.selectNodeContents(text);
            const box = words.getBoundingClientRect();
            return Math.round(rtl ? box.right : box.left);
          }),
        locale === "ar",
      );
      expect(starts).toHaveLength(6);
      for (const [title, address] of [[0, 2], [3, 5]] as const) expect(Math.abs((starts[title] ?? 0) - (starts[address] ?? 0)), starts.join(" ")).toBeLessThanOrEqual(1);
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
        expect(await axe(page), `${locale} ${scheme}`).toEqual([]);
      }
      await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
      await shot(page, `visibility-${locale}`);
    });
  }
});

/**
 * "Mit Linkyo gemacht" (ADR 0121): a switch everyone sees and only Pro can change. The demo has no plans, so every demo
 * account is Free: the switch stays on and says why, with its own link to the plan, and a press changes nothing. Pro's
 * side (a page without the credit) is the stub's: e2e/stub-app.spec.ts.
 */
test.describe("Settings › Visibility › Footer on Free (ADR 0121)", () => {
  test.skip(stubEnabled, "Runs on the demo build: it signs in with the demo code.");

  for (const locale of ["de", "ar"] as const) {
    test(`${locale}: the credit switch is on and locked, names Pro, leads to the plan, and nothing is stored`, async ({ page }) => {
      const m = await signedIn(page, locale);
      const v = m.app.visibility;
      await page.goto(`/${locale}/app/settings/visibility`);
      await expect(heading(page)).toHaveText(v.title);
      await expect(page.locator("#visibility-footer")).toHaveText(v.groups.footer);

      const credit = page.locator("#visibility-credit");
      await expect(credit).toHaveAttribute("role", "switch");
      await expect(credit).toBeChecked();
      await expect(credit).toHaveAttribute("aria-disabled", "true");
      // Still in the tab order, with the reason read with it.
      await expect(page.locator("#visibility-credit-description")).toHaveText(v.creditHint);
      await credit.focus();
      await expect(credit).toBeFocused();
      await page.keyboard.press("Space");
      // Playwright waits for an enabled control; aria-disabled is the point here, so the press is forced.
      await credit.click({ force: true });
      await expect(credit).toBeChecked();
      expect(await stored(page)).toBeNull();

      const group = page.locator('section[aria-labelledby="visibility-footer"]');
      await expect(group).toContainText("Pro");
      const plan = group.getByRole("link", { name: m.app.settings.plan.open });
      await expect(plan).toHaveAttribute("href", `/${locale}/app/settings/plan`);
      // A 44 px target, never underlined.
      const box = await plan.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect(await plan.evaluate((link) => getComputedStyle(link).textDecorationLine)).toBe("none");

      await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
        expect(await axe(page), `${locale} ${scheme}`).toEqual([]);
      }
      await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
      await shot(page, `visibility-credit-${locale}`);

      await plan.click();
      await page.waitForURL(`**/${locale}/app/settings/plan`);
    });
  }
});

test.describe("help in the dashboard (W-04)", () => {
  test.skip(stubEnabled, "Runs on the demo build: it signs in with the demo code.");

  test("the Settings row opens the help page in the same tab", async ({ page }) => {
    const m = await signedIn(page, "de");
    await page.goto("/de/app/settings");
    const row = page.locator("#main").getByRole("link", { name: new RegExp(`^${m.app.settings.rows.help}`) });
    await expect(row).toHaveAttribute("href", "/de/hilfe");
    await expect(row).not.toHaveAttribute("target", /.+/);
    await row.click();
    await page.waitForURL("**/de/hilfe");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("the rail's ? opens the screen's own article, or the help page", async ({ page, isMobile }) => {
    test.skip(isMobile, "the rail is on laptops");
    const m = await signedIn(page, "de");
    const rail = page.locator("[data-nav]").getByRole("link", { name: m.app.settings.rows.help, exact: true });
    for (const [screen, target] of [
      ["/de/app/analytics", "/de/hilfe#statistik"],
      ["/de/app/settings/address", "/de/hilfe#seitenadresse"],
      ["/de/app/settings/legal", "/de/hilfe#impressum"],
      ["/de/app/settings/account", "/de/hilfe#konto-loeschen"],
      ["/de/app/settings/publishing", "/de/hilfe#veroeffentlichen"],
      ["/de/app", "/de/hilfe#teilen"],
      ["/de/app/settings", "/de/hilfe"],
    ] as const) {
      await page.goto(screen);
      await expect(heading(page)).toBeVisible();
      await expect(rail, screen).toHaveAttribute("href", target);
    }
    await page.goto("/de/app/analytics");
    await rail.click();
    await page.waitForURL("**/de/hilfe#statistik");
  });

  test("each screen with an article links to it: Stats, Page address, Legal notice, Account, Home's link card", async ({ page }) => {
    await signedIn(page, "en");
    await seed(page);
    for (const [screen, slug] of [
      ["/en/app/analytics", "statistik"],
      ["/en/app/settings/address", "seitenadresse"],
      ["/en/app/settings/legal", "impressum"],
      ["/en/app/settings/account", "konto-loeschen"],
      ["/en/app", "teilen"],
    ] as const) {
      await page.goto(screen);
      await expect(heading(page)).toBeVisible();
      const link = page.locator(`#main a[href="/en/help#${slug}"]`).first();
      await expect(link, screen).toBeVisible();
      // Its name says it is help, and contains what it shows (WCAG 2.5.3).
      const name = await link.evaluate((element) => element.textContent);
      expect(name, screen).toContain(en.app.settings.helpLinks[slug]);
    }
    await page.goto("/en/app/settings/address");
    await page.locator('#main a[href="/en/help#seitenadresse"]').click();
    await page.waitForURL("**/en/help#seitenadresse");
  });
});

test.describe("laptops and small phones (leftovers 1 and 2)", () => {
  test.skip(stubEnabled, "Runs on the demo build: it signs in with the demo code.");

  test("at 1920 no screen leaves a dead band: Stats, Invite, Settings and its form panes", async ({ page, isMobile }) => {
    test.skip(isMobile, "a 1920 px window");
    await page.setViewportSize({ width: 1920, height: 1080 });
    await signedIn(page, "de");
    await seed(page);
    for (const screen of ["/de/app/analytics", "/de/app/invite", "/de/app/settings", "/de/app/settings/address", "/de/app/settings/legal", "/de/app/settings/visibility"]) {
      await page.goto(screen);
      await expect(heading(page)).toBeVisible();
      await page.waitForLoadState("networkidle");
      // The room the screen has: from the panel's edge to the live preview (or the window's end).
      const free = await page.evaluate(() => {
        const column = document.querySelector("#main [data-screen-column]")?.getBoundingClientRect();
        const preview = document.querySelector("aside")?.getBoundingClientRect();
        const end = preview && preview.width > 0 ? preview.left : document.documentElement.clientWidth;
        // The widest thing in the column: its groups stand in two columns where there is the room.
        const items = [...document.querySelectorAll("#main [data-screen-column] > *")].map((item) => item.getBoundingClientRect().right);
        return column ? { column: Math.round(end - column.right), content: Math.round(end - Math.max(...items)) } : null;
      });
      expect(free, screen).not.toBeNull();
      // The column reaches the end of its room, but for the gutter (32 px) and the preview's own space.
      expect(free?.column, `${screen}: free beside the column`).toBeLessThanOrEqual(120);
      expect(free?.content, `${screen}: free beside the content`).toBeLessThanOrEqual(120);
    }
  });

  test("ar at 360: each short day name fits under its bar on Home", async ({ page, isMobile }) => {
    test.skip(!isMobile, "a phone");
    await page.setViewportSize({ width: 360, height: 780 });
    await signedIn(page, "ar");
    await seed(page);
    // The week's bars: the chart's own list (the lists beside it are the top links and sources).
    const days = page.locator("#stats-title").locator("xpath=ancestor::section[1]").locator("figure ol > li > span:last-child");
    await expect(days).toHaveCount(7);
    const fits = await days.evaluateAll((labels) => labels.map((label) => ({ text: label.textContent, wide: label.scrollWidth, room: label.parentElement?.clientWidth ?? 0 })));
    for (const day of fits) expect(day.wide, day.text).toBeLessThanOrEqual(day.room);
    expect(fits.map((day) => day.text)).not.toContain("الخميس");
  });
});

// ---------------------------------------------------------------------------------------------
// The public side, with real accounts (the stand-in for Supabase): the offline page and noindex.

const STUB = `http://127.0.0.1:${process.env.STUB_SUPABASE_PORT ?? "55103"}`;
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const tokenFor = (id: string) => `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: id, role: "authenticated", exp: 4_070_908_800 })}.stub`;

async function stubSeed(data: Record<string, unknown>) {
  const response = await fetch(`${STUB}/__stub/seed`, { method: "POST", body: JSON.stringify(data) });
  if (!response.ok) throw new Error(`stub seed failed: ${String(response.status)}`);
}

/** An active, onboarded account whose page has two links and a project, with the given visibility and theme. */
async function stubPage(id: string, username: string, locale: Locale, visibility?: Record<string, unknown>, theme: Record<string, unknown> = { template: "nocturne" }) {
  const block = (extra: Record<string, unknown>) => ({ visible: true, highlight: false, ...extra });
  await stubSeed({
    users: { [id]: { id, email: `${username}@example.com` } },
    profiles: { [id]: { id, username, locale, status: "active", created_at: "2026-11-01T00:00:00Z" } },
    sites: {
      [id]: {
        profile_id: id,
        kind: null,
        onboarded: true,
        prepared: null,
        page: {
          profile: { username, displayName: "Mila Berg", bio: "Songs and shows.", tagline: "Singer", avatar: { src: "none:", alt: "" }, verified: false, locale, ...(visibility ? { visibility } : {}) },
          blocks: [
            block({ id: "l1", type: "link", title: "Tickets", url: "https://example.com/tickets" }),
            block({ id: "p1", type: "project", slug: "harbour", title: "Harbour", summary: "A record." }),
          ],
        },
        theme,
        legal: { name: "", address: "", email: "", phone: "" },
        updated_at: "2026-11-20T10:00:00Z",
      },
    },
  });
}

const robots = (page: Page) => page.locator('meta[name="robots"]').getAttribute("content");

test.describe("a paused page, seen by visitors (stub)", () => {
  test.skip(!stubEnabled, "Needs the stub build and the Supabase stand-in (E2E_STUB=1).");

  for (const locale of ["de", "ar"] as const) {
    test(`${locale}: the calm offline page with noindex, no block and no counter; unpaused it is back`, async ({ page, context }) => {
      const id = randomUUID();
      const username = `pz-${randomUUID().replaceAll("-", "").slice(0, 8)}`;
      await stubPage(id, username, locale, { paused: true });
      const counted: string[] = [];
      page.on("request", (request) => {
        if (request.url().includes("/api/collect")) counted.push(request.url());
      });
      const response = await page.goto(`/${username}`);
      expect(response?.status()).toBe(200);
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mila Berg");
      await expect(page.getByText(MESSAGES[locale].app.visibility.offline.title)).toBeVisible();
      await expect(page.getByText("Tickets")).toHaveCount(0);
      await expect(page.getByText("Singer")).toHaveCount(0);
      expect(await robots(page)).toBe("noindex, nofollow");
      await page.waitForLoadState("networkidle");
      expect(counted).toEqual([]);
      expect(await context.cookies()).toEqual([]);
      // Its project page is offline too.
      expect((await page.goto(`/${username}/harbour`))?.status()).toBe(404);
      await page.goto(`/${username}`);
      expect(await axe(page)).toEqual([]);
      await shot(page, `paused-public-${locale}`);

      // Unpaused, with a search title and description: the page is back after revalidation.
      await stubPage(id, username, locale, { title: "Mila Berg – Live", description: "Tickets and new songs." });
      const dropped = await page.request.post("/api/account/revalidate", { headers: { Authorization: `Bearer ${tokenFor(id)}` }, data: {} });
      expect(dropped.status()).toBe(200);
      await page.goto(`/${username}`);
      await expect(page.getByText("Tickets").first()).toBeVisible();
      expect(await robots(page)).toBe("index, follow");
      await expect(page).toHaveTitle("Mila Berg – Live");
      expect(await page.locator('meta[name="description"]').getAttribute("content")).toBe("Tickets and new songs.");
      expect(await page.locator('meta[property="og:title"]').getAttribute("content")).toBe("Mila Berg – Live");
      await page.waitForLoadState("networkidle");
      expect(counted.length).toBeGreaterThan(0);
    });
  }

  test("search engines off: noindex, nofollow on a page that is otherwise the same", async ({ page }) => {
    const id = randomUUID();
    const username = `nx-${randomUUID().replaceAll("-", "").slice(0, 8)}`;
    await stubPage(id, username, "en", { search: false });
    await page.goto(`/${username}`);
    await expect(page.getByText("Tickets").first()).toBeVisible();
    expect(await robots(page)).toBe("noindex, nofollow");
  });

  test("the link card carries the search title and description, and stays small", async ({ page, request }) => {
    const id = randomUUID();
    const username = `og-${randomUUID().replaceAll("-", "").slice(0, 8)}`;
    // The card's address as the page names it (og:image), on this server.
    const cardUrl = async () => {
      await page.goto(`/${username}`);
      const content = (await page.locator('meta[property="og:image"]').getAttribute("content")) ?? "";
      const url = new URL(content);
      return `${url.pathname}${url.search}`;
    };
    await stubPage(id, username, "de");
    const first = await request.get(await cardUrl());
    expect(first.status()).toBe(200);
    const plain = await first.body();
    await stubPage(id, username, "de", { title: "Mila Berg – Live", description: "Tickets und neue Songs." });
    expect((await request.post("/api/account/revalidate", { headers: { Authorization: `Bearer ${tokenFor(id)}` }, data: {} })).status()).toBe(200);
    const own = await request.get(await cardUrl());
    expect(own.status()).toBe(200);
    expect(own.headers()["content-type"]).toContain("image/jpeg");
    const card = await own.body();
    expect(card.length).toBeLessThan(300_000);
    // The same page and address with its own texts draws another card.
    expect(Buffer.compare(card, plain)).not.toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------
// The QR code of a page on computers (ADR 0101) on real pages: /u codes carry the `?src=qr` marker, so a scan is
// counted as "QR code"; the owner's own box in "View my page" carries none.

/** Signs the browser in as this stub account: the session cookie the app's Supabase client reads (no e-mail, no code). */
async function stubSignIn(context: BrowserContext, baseURL: string | undefined, id: string, email: string) {
  const session = {
    access_token: tokenFor(id),
    refresh_token: "stub-refresh",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: 4_070_908_800,
    user: { id, aud: "authenticated", role: "authenticated", email, app_metadata: {}, user_metadata: {}, created_at: "2026-11-01T00:00:00Z" },
  };
  const host = new URL(STUB).hostname.split(".")[0] ?? "127";
  await context.addCookies([{ name: `sb-${host}-auth-token`, value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`, url: baseURL ?? "http://localhost:3100" }]);
}

const qrBox = (page: Page, locale: Locale) => page.getByRole("complementary", { name: MESSAGES[locale].creator.desktopQr.title });
const qrPath = (page: Page) => page.locator("aside[data-desktop-qr] svg[role=img] path").getAttribute("d");
const qrName = (page: Page) => page.locator("aside[data-desktop-qr] svg[role=img]").getAttribute("aria-label");
const freshName = (prefix: string) => `${prefix}-${randomUUID().replaceAll("-", "").slice(0, 8)}`;

/** Where the box stands now: its fit, its position and whether it lies below the page's footer. */
const qrPlace = (page: Page) =>
  page.evaluate(() => {
    const element = document.querySelector<HTMLElement>("aside[data-desktop-qr]");
    const footers = [...document.querySelectorAll("footer")].filter((footer) => footer.getBoundingClientRect().height > 0);
    const top = element?.getBoundingClientRect().top ?? -Infinity;
    return {
      fit: element?.dataset.desktopQr ?? null,
      position: element ? getComputedStyle(element).position : null,
      belowFooter: footers.every((footer) => footer.getBoundingClientRect().bottom <= top + 0.5),
    };
  });

test.describe("the QR code of a page on computers (stub)", () => {
  test.skip(!stubEnabled, "Needs the stub build and the Supabase stand-in (E2E_STUB=1).");

  for (const locale of ["de", "ar"] as const) {
    test(`${locale}: /u/<name> shows the box with the page's address and the marker; switched off or paused, none`, async ({ page, context, baseURL, isMobile }) => {
      const origin = new URL(baseURL ?? "http://localhost:3100").origin;
      const id = randomUUID();
      const username = freshName("qr");
      await stubPage(id, username, locale);
      const foreign: string[] = [];
      page.on("request", (request) => {
        if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== origin) foreign.push(request.url());
      });
      if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/${username}`);
      await expect(page.getByText("Tickets").first()).toBeVisible();
      if (isMobile) {
        // A phone: the markup is there, nothing of it is shown or read out.
        await expect(page.locator("aside[data-desktop-qr]")).toHaveCount(1);
        await expect(page.locator("aside[data-desktop-qr]")).toBeHidden();
        await expect(qrBox(page, locale)).toHaveCount(0);
      } else {
        await expect(qrBox(page, locale)).toBeVisible();
        await expect(page.locator("aside[data-desktop-qr]")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
        // Today's address (no creator domain in this build): the served origin and the name, read without the marker.
        expect(await qrName(page)).toBe(MESSAGES[locale].creator.desktopQr.label.replace("{address}", `${new URL(origin).host}/${username}`));
        // The code itself carries the marker, so a scan counts as "QR code".
        expect(await qrPath(page)).toBe(qrModules(`${origin}/${username}?src=qr`).path);
      }
      await page.waitForLoadState("networkidle");
      expect(foreign).toEqual([]);
      expect(await context.cookies()).toEqual([]);
      expect(await axe(page)).toEqual([]);
      const shown = await (await page.request.get(`/${username}`)).text();

      // Switched off: not a byte of it in the page.
      await stubPage(id, username, locale, { desktopQr: false });
      expect((await page.request.post("/api/account/revalidate", { headers: { Authorization: `Bearer ${tokenFor(id)}` }, data: {} })).status()).toBe(200);
      await page.goto(`/${username}`);
      await expect(page.getByText("Tickets").first()).toBeVisible();
      await expect(page.locator("[data-desktop-qr]")).toHaveCount(0);
      const off = await (await page.request.get(`/${username}`)).text();
      expect(off).not.toContain("desktop_qr");
      // What the box adds to the page's response (spec §11: measured, not budgeted; HTML and RSC payload, phones too).
      const size = (html: string) => `${String(Buffer.byteLength(html))} B raw, ${String(gzipSync(html).length)} B gzip`;
      test.info().annotations.push({ type: "desktop-qr-bytes", description: `${locale} /u: with the box ${size(shown)}; switched off ${size(off)}` });

      // Paused: the offline page, no box.
      await stubPage(id, username, locale, { paused: true });
      expect((await page.request.post("/api/account/revalidate", { headers: { Authorization: `Bearer ${tokenFor(id)}` }, data: {} })).status()).toBe(200);
      await page.goto(`/${username}`);
      await expect(page.getByText(MESSAGES[locale].app.visibility.offline.title)).toBeVisible();
      await expect(page.locator("[data-desktop-qr]")).toHaveCount(0);
    });
  }

  test("a project page's code holds the project's own address with the marker", async ({ page, baseURL, isMobile }) => {
    test.skip(isMobile, "the box shows on computers");
    const origin = new URL(baseURL ?? "http://localhost:3100").origin;
    const id = randomUUID();
    const username = freshName("qp");
    await stubPage(id, username, "de");
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(`/${username}/harbour`);
    await expect(qrBox(page, "de")).toBeVisible();
    expect(await qrPlace(page)).toMatchObject({ fit: "work", position: "fixed" });
    expect((await qrName(page)) ?? "").toMatch(new RegExp(`/${username}/harbour$`));
    expect(await qrPath(page)).toBe(qrModules(`${origin}/${username}/harbour?src=qr`).path);
    expect(await axe(page)).toEqual([]);
  });

  test("a Werkbogen page: the band at the page's end at 1440, beside the canvas at 1920", async ({ page, isMobile }) => {
    test.skip(isMobile, "the box shows on computers");
    const id = randomUUID();
    const username = freshName("qw");
    await stubPage(id, username, "de", undefined, { template: "werkbogen" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/${username}`);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(qrBox(page, "de")).toBeVisible();
    expect(await qrPlace(page)).toEqual({ fit: "work", position: "static", belowFooter: true });
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(`/${username}`);
    await expect(qrBox(page, "de")).toBeVisible();
    expect(await qrPlace(page)).toMatchObject({ fit: "work", position: "fixed" });
    expect(await axe(page)).toEqual([]);
  });

  test("View my page: the owner's own box holds the page's address with no marker; a paused page has none", async ({ page, context, baseURL, isMobile }) => {
    test.skip(isMobile, "the box shows on computers");
    const origin = new URL(baseURL ?? "http://localhost:3100").origin;
    const id = randomUUID();
    const username = freshName("qo");
    await stubPage(id, username, "de");
    await stubSignIn(context, baseURL, id, `${username}@example.com`);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/de/app/preview");
    await expect(page.getByRole("heading", { level: 1, name: "Mila Berg" })).toBeVisible();
    // Loaded with its encoder once the page is drawn (next/dynamic), as on the public page beside the column.
    const owner = page.locator("aside[data-desktop-qr]");
    await expect(owner).toBeVisible();
    await expect(owner).toHaveAttribute("data-desktop-qr", "column");
    expect(await qrPath(page)).toBe(qrModules(`${origin}/${username}`).path);
    expect(await page.locator("aside[data-desktop-qr] svg[role=img]").getAttribute("aria-label")).toBe(de.creator.desktopQr.label.replace("{address}", `${new URL(origin).host}/${username}`));
    expect(await axe(page)).toEqual([]);

    // Paused: the owner still sees the page (with the note), but it offers visitors no code.
    await stubPage(id, username, "de", { paused: true });
    await page.goto("/de/app/preview");
    await expect(page.locator("[data-paused-note]")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Mila Berg" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(page.locator("aside[data-desktop-qr]")).toHaveCount(0);
  });
});
