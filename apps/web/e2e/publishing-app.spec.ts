import AxeBuilder from "@axe-core/playwright";
import type { Block as PageBlock } from "@linkyo/blocks";
import { expect as baseExpect, test as base, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

import type { Database } from "../src/lib/supabase/database.types";
import { toJson } from "../src/lib/supabase/json";
import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";
import { withoutBookings } from "./home-notices";
import { createRealAccount, createTeamMember, expect, realEnabled, seedPage, seedRelease, service, signIn, signInTeam, test, uniqueName, type RealAccount } from "./real";

/**
 * Manual publishing (ADR 0098): the working copy and what visitors see ("release"). The demo cases run in a demo
 * build (no Supabase env), where the browser's storage holds both copies (`site.release`); the `@real` cases at the
 * end run against the local Supabase stack with NEXT_PUBLIC_MANUAL_PUBLISHING=1 in the build.
 *
 * The words checked are the dashboard's own (de by default): "Änderungen veröffentlichen", "Mit Änderungen", "Live".
 */

const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;
type Messages = (typeof MESSAGES)[Locale];
const STORAGE_KEY = "linkyo.demo.v1";
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } as const;
const p = de.app.publishing;

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

const heading = (page: Page) => page.locator("#main h1").first();

/** Signs up in demo mode and leaves the welcome flow with "Später": a new account, so manual publishing is on. */
async function signedIn(page: Page, locale: Locale = "de"): Promise<Messages> {
  const name = `pub-${unique()}`;
  await page.goto(`/${locale}/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL(`**/${locale}/app/welcome`);
  await page.getByRole("button", { name: MESSAGES[locale].app.welcome.skip, exact: true }).click();
  await page.waitForURL(`**/${locale}/app`);
  await baseExpect(heading(page)).toBeVisible();
  return MESSAGES[locale];
}

interface Block {
  id: string;
  type: string;
  title: string;
  [key: string]: unknown;
}
const link = (id: string, title: string): Block => ({ id, type: "link", title, url: `https://example.com/${id}`, visible: true, highlight: false });

/**
 * The page as both copies hold it: `blocks` published an hour ago (what setManualPublishing(true) and a publish
 * store), then `extra` added to the working copy only. Profile settings that apply at once (`visibility`,
 * `mediaKit`) never go into the release.
 */
async function seed(page: Page, blocks: Block[], extra: Block[] = [], profile: Record<string, unknown> = {}) {
  await page.evaluate(
    ([key, published, added, settings]) => {
      const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as {
        session: { accountId: string };
        sites: Record<string, { page: { profile: Record<string, unknown>; blocks: unknown[] }; theme: unknown; release?: unknown }>;
      };
      const site = db.sites[db.session.accountId];
      if (!site) throw new Error("no site");
      Object.assign(site.page.profile, settings);
      site.page.blocks = [...published, ...added];
      const { visibility: _visibility, mediaKit: _mediaKit, ...shared } = site.page.profile;
      site.release = { page: { profile: shared, blocks: published }, theme: site.theme, publishedAt: new Date(Date.now() - 3_600_000).toISOString() };
      window.localStorage.setItem(key, JSON.stringify(db));
    },
    [STORAGE_KEY, blocks, extra, profile] as const,
  );
  await page.reload();
  await baseExpect(heading(page).or(page.locator("[data-publish-return]"))).toBeVisible();
}

/** The demo store's copy of this account's site. */
const stored = (page: Page) =>
  page.evaluate((key) => {
    const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as {
      session: { accountId: string };
      sites: Record<string, { page: { blocks: Block[] }; theme: { template?: string }; release?: { page: { blocks: Block[] }; theme: { template?: string }; publishedAt: string } }>;
    };
    return db.sites[db.session.accountId] ?? null;
  }, STORAGE_KEY);

/** Manual publishing off, as for an account from before the feature: no release, the Home offer not yet answered. */
async function existingAccount(page: Page) {
  await page.evaluate((key) => {
    const db = JSON.parse(window.localStorage.getItem(key) ?? "{}") as { session: { accountId: string }; sites: Record<string, { release?: unknown }> };
    const site = db.sites[db.session.accountId];
    if (site) delete site.release;
    window.localStorage.setItem(key, JSON.stringify(db));
    for (const name of Object.keys(window.localStorage)) if (name.startsWith("linkyo.app.publishingIntro.")) window.localStorage.removeItem(name);
  }, STORAGE_KEY);
}

/** The publish button where this width shows it: the phone's top bar, or the screen's toolbar from `lg`. */
const shellButton = (page: Page, isMobile: boolean, m: Messages = de) =>
  (isMobile ? page.locator("header[data-app-hide]") : page.locator("[data-app-toolbar]")).getByRole("button", { name: m.app.publishing.buttonLong, exact: true });

/** Home's one notice, here that changes are still private (it opens the sheet). */
const notice = (page: Page) => page.locator("[data-home-notice]");

/** Every visible "Änderungen veröffentlichen" on the screen (bar, toolbar, the strip). */
const anyPublishButton = (page: Page, m: Messages = de) => page.getByRole("button", { name: m.app.publishing.buttonLong, exact: true }).locator("visible=true");

const sheet = (page: Page) => page.getByRole("dialog").filter({ has: page.locator("[data-publish-sheet]") });
const strip = (page: Page) => page.locator("[data-publish-return]");
const segment = (page: Page, name: string) => strip(page).getByRole("radio", { name, exact: true });
/** A visible button by its exact name (the sheet has its confirm in the phone's navigation row and in its footer from `lg`). */
const visibleButton = (scope: Locator | Page, name: string) => scope.getByRole("button", { name, exact: true }).locator("visible=true").first();
const toast = (page: Page, text: string) => page.locator("ol li").filter({ hasText: text });

/** Adds a link from the Add sheet, as a creator does (de), on the editor (opened unless it is the screen already). */
async function addLink(page: Page, title: string) {
  if (!new URL(page.url()).pathname.endsWith("/de/app/editor")) await page.goto("/de/app/editor");
  await baseExpect(heading(page)).toHaveText(de.app.editor.title);
  await visibleButton(page, de.app.nav.add).click();
  await page.getByRole("dialog", { name: de.app.add.title }).getByRole("button", { name: /^Link Beliebige Website/ }).click();
  const edit = page.getByRole("dialog", { name: `${de.dashboard.types.link} hinzufügen` });
  await edit.getByLabel(de.app.fields.title, { exact: true }).fill(title);
  await edit.getByLabel(de.app.fields.url, { exact: true }).fill(`https://example.com/${title.toLowerCase().replace(/\s+/g, "-")}`);
  await visibleButton(edit, de.app.edit.add).click();
  await baseExpect(edit).toBeHidden();
}

/** Where keyboard focus is: tag, text and whether it is the strip's checked segment or the screen's title. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement;
    return {
      body: !active || active === document.body,
      title: active?.matches("main h1") ?? false,
      checkedSegment: active?.matches("[data-publish-return] [data-state=on]") ?? false,
      text: (active?.textContent ?? "").trim().slice(0, 40),
    };
  });

async function axe(page: Page) {
  // A colour scheme just switched starts colour transitions: axe waits until they ran (LEFTOVERS 23).
  await page.evaluate(() => Promise.all(document.getAnimations().filter((animation) => animation instanceof CSSTransition).map((animation) => animation.finished.catch(() => undefined))));
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return results.violations.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`);
}

/** axe in light and in dark, back to light at the end. */
async function axeBoth(page: Page, label: string) {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    baseExpect.soft(await axe(page), `${label} (${scheme})`).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
}

/** Requests that leave the origin (the demo makes none: no Supabase, no player, no font host). */
function foreignRequests(page: Page, origin: string): string[] {
  const foreign: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (/^https?:/.test(url) && new URL(url).origin !== origin) foreign.push(url);
  });
  return foreign;
}

// ─── The hit test of dashboard-polish.spec.ts ──────────────────────────────────────────────────

interface Target {
  tag: string;
  name: string;
  drawn: [number, number];
  hit: [number, number];
}

/** Every control in `scope` with its drawn size and the area a finger reaches (`elementFromPoint` along its centre lines). */
function probeTargets(scopeSelector: string): Target[] {
  const scope = document.querySelector(scopeSelector);
  if (!scope) throw new Error(`no ${scopeSelector}`);
  const interactive =
    "a[href], button, summary, select, textarea, input:not([type=hidden]), [role=button], [role=tab], [role=switch], [role=radio], [role=checkbox], [role=menuitem], [role=link], label:has(input), [tabindex]:not([tabindex='-1'])";
  const reach = 40;
  const found: Target[] = [];
  const hits = (element: Element, x: number, y: number) => {
    const hit = document.elementFromPoint(x, y);
    return !!hit && (hit === element || element.contains(hit) || (element.tagName === "LABEL" && hit.closest("label") === element));
  };
  const run = (element: Element, cx: number, cy: number, horizontal: boolean, limit: number): number => {
    const at = (d: number) => (horizontal ? hits(element, cx + d, cy) : hits(element, cx, cy + d));
    if (!at(0)) return 0;
    let low = 0;
    let high = 0;
    while (low > -limit && at(low - 1)) low--;
    while (high < limit && at(high + 1)) high++;
    return high - low + 1;
  };
  for (const element of scope.querySelectorAll(interactive)) {
    if (element.closest("[inert], [aria-hidden=true]")) continue;
    if (element.matches(":disabled")) continue;
    const style = getComputedStyle(element);
    if (style.visibility === "hidden" || style.display === "none" || style.pointerEvents === "none") continue;
    if (element.getBoundingClientRect().width <= 2 || element.getBoundingClientRect().height <= 2) continue;
    if (element.tagName === "INPUT" && element.closest("label")) continue;
    element.scrollIntoView({ block: "center", inline: "nearest" });
    const box = element.getBoundingClientRect();
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    if (cy < 0 || cy > innerHeight || cx < 0 || cx > innerWidth) continue;
    found.push({
      tag: element.tagName.toLowerCase() + (element.getAttribute("role") ? `[${element.getAttribute("role") ?? ""}]` : ""),
      name: (element.getAttribute("aria-label") ?? element.textContent).replace(/\s+/g, " ").trim().slice(0, 40),
      drawn: [Math.round(box.width), Math.round(box.height)],
      hit: [run(element, cx, cy, true, Math.ceil(box.width / 2 + reach)), run(element, cx, cy, false, Math.ceil(box.height / 2 + reach))],
    });
  }
  return found;
}

/** Every control in `scope` is reached at 44 × 44 px, and there is at least `least` of them. */
async function expectBigTargets(page: Page, label: string, scope: string, least = 1) {
  const targets = await page.evaluate(probeTargets, scope);
  baseExpect(targets.length, `${label}: controls found`).toBeGreaterThanOrEqual(least);
  baseExpect(
    targets.filter((target) => target.hit[0] < 44 || target.hit[1] < 44).map((target) => `${target.tag} "${target.name}" is drawn ${target.drawn.join("×")} and reached at ${target.hit.join("×")}`),
    `${label}: controls under 44 × 44 px`,
  ).toEqual([]);
  return targets;
}

// ─── Demo build ────────────────────────────────────────────────────────────────────────────────

base.describe("manual publishing in a demo build (ADR 0098)", () => {
  base.skip(realEnabled, "Demo mode; the @real tests below cover real accounts.");

  base.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    // A pasted link asks for its title: answered here, so nothing leaves for example.com.
    await page.route("**/api/link-metadata**", (route) => route.fulfill({ json: {} }));
  });

  base("a new account has it on with the date; an existing one is offered it on Home, once", async ({ page }) => {
    await signedIn(page);
    // Home without the notices of others: nothing to publish, so no notice; it is on, so no offer.
    await withoutBookings(page);
    await baseExpect(heading(page)).toBeVisible();
    await baseExpect(notice(page)).toHaveCount(0);
    await baseExpect(page.getByRole("heading", { name: p.intro.title })).toHaveCount(0);

    // The switch has a pane of its own, whose title names it.
    await page.goto("/de/app/settings/publishing");
    await baseExpect(heading(page)).toHaveText(de.app.settings.panes.publishing);
    const manual = page.locator("#manual-publishing");
    await baseExpect(manual).toHaveAttribute("aria-checked", "true");
    // The demo has no public page: the footer says so, and nothing about what visitors see (spec §3.4).
    const footer = page.locator("section:has(#manual-publishing) [role=status]");
    await baseExpect(footer).toHaveText(p.setting.demo);
    const release = (await stored(page))?.release;
    baseExpect(release?.publishedAt).toBeTruthy();

    // An account from before the feature: Home offers it. "Ausblenden" keeps it away, also after a reload.
    await existingAccount(page);
    await page.goto("/de/app");
    const intro = page.getByRole("heading", { name: p.intro.title });
    await baseExpect(intro).toBeVisible();
    await page.getByRole("button", { name: p.intro.dismiss, exact: true }).click();
    await baseExpect(intro).toHaveCount(0);
    baseExpect((await focused(page)).body).toBe(false);
    await page.reload();
    await baseExpect(heading(page)).toBeVisible();
    await baseExpect(intro).toHaveCount(0);

    // Asked again (a fresh browser): "Einschalten" switches it on and the card is gone.
    await existingAccount(page);
    await page.reload();
    await baseExpect(intro).toBeVisible();
    await page.getByRole("button", { name: p.intro.on, exact: true }).click();
    await baseExpect(toast(page, p.toast.on.title)).toBeVisible();
    await baseExpect(intro).toHaveCount(0);
    baseExpect((await focused(page)).body).toBe(false);
    await baseExpect.poll(async () => Boolean((await stored(page))?.release)).toBe(true);
  });

  base("the whole welcome flow, then away from its done step by the address bar: manual publishing is on (D1.10)", async ({ page }) => {
    // Through every step to "Your page is ready", then straight to /en/app (not the step's own buttons): the default
    // of a new account (ADR 0098) starts when the page is made, not only when the flow is finished by its buttons.
    const name = `pub-${unique()}`;
    const words = en.app;
    await page.goto(`/en/signup?name=${name}`);
    await page.waitForLoadState("networkidle");
    await page.locator("#signup-email").fill(`${name}@example.com`);
    await page.locator("form button[type=submit]").click();
    await enterDemoCode(page);
    await page.waitForURL("**/en/app/welcome");
    await page.getByText("Music", { exact: true }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByLabel("Your artist name").fill("Mila Aurel");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Create my page" }).click();
    await baseExpect(page.getByRole("heading", { name: "Your page is ready, Mila Aurel" })).toBeVisible();
    // It runs on in the background (it waits for the links' details first): on once the copy for visitors is kept.
    await baseExpect.poll(async () => Boolean((await stored(page))?.release?.publishedAt), { timeout: 15_000 }).toBe(true);

    await page.goto("/en/app");
    await baseExpect(heading(page)).toBeVisible();
    await baseExpect(page.getByRole("heading", { name: words.publishing.intro.title })).toHaveCount(0);
    await page.goto("/en/app/settings/publishing");
    await baseExpect(page.locator("#manual-publishing")).toHaveAttribute("aria-checked", "true");
  });

  base("details that come after the page was made are in the release once the done step's button is pressed (D1.10)", async ({ page }) => {
    base.setTimeout(90_000);
    // The platform answers after ENRICH_WAIT_MS (5 s): the switch-on when the page was made takes the page without
    // the video's real title; the done step's button must publish it, so visitors get the page the flow finished.
    const title = "Late Title From The Platform";
    await page.route("**/api/link-metadata**", async (route) => {
      await new Promise((done) => setTimeout(done, 7_000));
      await route.fulfill({ json: { title } });
    });
    const name = `pub-${unique()}`;
    await page.goto(`/en/signup?name=${name}`);
    await page.waitForLoadState("networkidle");
    await page.locator("#signup-email").fill(`${name}@example.com`);
    await page.locator("form button[type=submit]").click();
    await enterDemoCode(page);
    await page.waitForURL("**/en/app/welcome");
    await page.getByText("Music", { exact: true }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByLabel("Your artist name").fill("Mila Aurel");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByLabel(en.app.welcome.kinds.music.links).fill("https://www.youtube.com/watch?v=aqz-KE-bpKQ");
    await page.getByRole("button", { name: "Create my page" }).click();
    await baseExpect(page.getByRole("heading", { name: "Your page is ready, Mila Aurel" })).toBeVisible();

    const titles = (blocks: Block[] | undefined) => (blocks ?? []).map((block) => block.title);
    // On by itself after at most 5 s, without the title; the title reaches the working copy a little later.
    await baseExpect.poll(async () => Boolean((await stored(page))?.release?.publishedAt), { timeout: 15_000 }).toBe(true);
    await baseExpect.poll(async () => titles((await stored(page))?.page.blocks), { timeout: 15_000 }).toContain(title);
    baseExpect(titles((await stored(page))?.release?.page.blocks)).not.toContain(title);

    await page.getByRole("button", { name: en.app.welcome.toDashboard, exact: true }).click();
    await page.waitForURL("**/en/app");
    await baseExpect.poll(async () => titles((await stored(page))?.release?.page.blocks), { timeout: 15_000 }).toContain(title);
    // Nothing is left to publish: Home shows no notice for changes the owner never made.
    await withoutBookings(page);
    await baseExpect(heading(page)).toBeVisible();
    await baseExpect(notice(page)).toHaveCount(0);
  });

  base("an edit: the button, the status and Home's notice; View my page with Live; publish by keyboard; no request leaves the origin", async ({ page, isMobile, baseURL }) => {
    base.setTimeout(120_000);
    const foreign = foreignRequests(page, new URL(baseURL ?? "http://localhost").origin);
    await signedIn(page);
    await withoutBookings(page);
    await seed(page, [link("l-tickets", "Tickets"), link("l-merch", "Merch")]);

    // A live setting (the pause) never makes the button appear by itself.
    await page.goto("/de/app/settings/visibility");
    const pause = page.getByRole("switch", { name: de.app.visibility.pause });
    await pause.click();
    await baseExpect(pause).toBeChecked();
    await page.waitForTimeout(800);
    await baseExpect(anyPublishButton(page)).toHaveCount(0);
    await pause.click();
    await baseExpect(pause).not.toBeChecked();

    // A new link: the button on this width, the save status, and Home's notice, which opens the sheet.
    await addLink(page, "Neuer Link");
    const button = shellButton(page, isMobile);
    await baseExpect(button).toBeVisible();
    if (isMobile) {
      await baseExpect(button).toHaveAccessibleDescription(p.pending);
      await baseExpect(page.locator("header[data-app-hide] p[role=status]")).toHaveText(de.app.save.unpublished);
    } else {
      await baseExpect(page.locator("[data-nav]").getByRole("button", { name: de.app.save.unpublished })).toBeVisible();
    }
    await page.goto("/de/app");
    await baseExpect(notice(page).getByRole("heading")).toHaveText(p.notice.title);
    await notice(page).getByRole("button", { name: p.notice.title, exact: true }).click();
    await baseExpect(sheet(page).getByRole("button", { name: p.sheet.preview, exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await baseExpect(sheet(page)).toBeHidden();
    // Focus goes back to what opened it.
    await baseExpect(notice(page).getByRole("button", { name: p.notice.title, exact: true })).toBeFocused();

    // View my page: "Mit Änderungen" has the link, "Live" does not, and ?show=live opens Live.
    await page.goto("/de/app/preview");
    await baseExpect(strip(page)).toBeVisible();
    await baseExpect(segment(page, p.preview.changes)).toHaveAttribute("aria-checked", "true");
    await baseExpect(page.getByText("Neuer Link", { exact: true })).toBeVisible();
    await segment(page, p.preview.live).click();
    await baseExpect(page).toHaveURL(/[?&]show=live/);
    await baseExpect(page.getByText("Neuer Link", { exact: true })).toHaveCount(0);
    await baseExpect(page.getByText("Tickets", { exact: true })).toBeVisible();
    await page.goto("/de/app/preview?show=live");
    await baseExpect(segment(page, p.preview.live)).toHaveAttribute("aria-checked", "true");
    await baseExpect(page.getByText("Neuer Link", { exact: true })).toHaveCount(0);

    // The sheet's "Vorschau ansehen" on View my page itself: it closes the sheet and shows the changes.
    await page.goto("/de/app/preview");
    await strip(page).getByRole("button", { name: p.buttonLong, exact: true }).click();
    await baseExpect(sheet(page)).toBeVisible();
    await sheet(page).getByRole("button", { name: p.sheet.preview, exact: true }).click();
    await baseExpect(sheet(page)).toBeHidden();
    await baseExpect(page).toHaveURL(/\/de\/app\/preview$/);
    await baseExpect(segment(page, p.preview.changes)).toHaveAttribute("aria-checked", "true");

    // Publish by keyboard from the editor: Enter opens the sheet, Enter publishes; focus lands on the title.
    await page.goto("/de/app/editor");
    await button.focus();
    await page.keyboard.press("Enter");
    await baseExpect(sheet(page)).toBeVisible();
    await baseExpect(sheet(page).getByText("1 neuer Block", { exact: true })).toBeVisible();
    await page.keyboard.press("Enter");
    await baseExpect(toast(page, p.toast.published.title)).toBeVisible();
    await baseExpect(toast(page, p.toast.published.title)).toContainText(p.toast.published.body);
    await baseExpect(sheet(page)).toBeHidden();
    await baseExpect(anyPublishButton(page)).toHaveCount(0);
    await baseExpect.poll(async () => (await focused(page)).title).toBe(true);
    baseExpect((await stored(page))?.release?.page.blocks.map((block) => block.title)).toEqual(["Neuer Link", "Tickets", "Merch"]);

    // Live now has it.
    await page.goto("/de/app/preview?show=live");
    await baseExpect(page.getByText("Neuer Link", { exact: true })).toBeVisible();

    // From View my page: focus goes to the strip's checked segment.
    await seed(page, [link("l-tickets", "Tickets"), link("l-merch", "Merch"), link("l-new", "Neuer Link")], [link("l-second", "Zweiter Link")]);
    await page.goto("/de/app/preview");
    const stripButton = strip(page).getByRole("button", { name: p.buttonLong, exact: true });
    await stripButton.focus();
    await page.keyboard.press("Enter");
    await baseExpect(sheet(page)).toBeVisible();
    await page.keyboard.press("Enter");
    await baseExpect(toast(page, p.toast.published.title)).toBeVisible();
    await baseExpect(stripButton).toHaveCount(0);
    await baseExpect.poll(async () => (await focused(page)).checkedSegment).toBe(true);

    baseExpect(foreign).toEqual([]);
  });

  base("discarding asks first, goes back to the published look, and Rückgängig brings the change back", async ({ page, isMobile }) => {
    await signedIn(page);
    await seed(page, [link("l-tickets", "Tickets")]);
    await page.goto("/de/app/design");
    const checked = page.locator("input[name=poster-template]:checked");
    const before = await checked.getAttribute("value");
    await page.locator("label:has(input[name=poster-template]:not(:checked))").first().click();
    await baseExpect(checked).not.toHaveAttribute("value", before ?? "");
    const after = await checked.getAttribute("value");
    await shellButton(page, isMobile).click();
    await baseExpect(sheet(page)).toBeVisible();
    await baseExpect(sheet(page).getByText(p.sheet.theme, { exact: true })).toBeVisible();

    // The question: focus on Cancel, Escape cancels it.
    await visibleButton(sheet(page), p.sheet.discard).click();
    const dialog = page.getByRole("alertdialog", { name: p.discard.title });
    await baseExpect(dialog).toBeVisible();
    await baseExpect(dialog.getByRole("button", { name: de.app.edit.cancel })).toBeFocused();
    await page.keyboard.press("Escape");
    await baseExpect(dialog).toBeHidden();
    baseExpect((await stored(page))?.theme.template).toBe(after);

    // Confirmed: the published template is back, in the store and in the picker.
    await visibleButton(sheet(page), p.sheet.discard).click();
    await baseExpect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: p.discard.confirm, exact: true }).click();
    await baseExpect(dialog).toBeHidden();
    await baseExpect(sheet(page)).toBeHidden();
    await baseExpect(checked).toHaveAttribute("value", before ?? "");
    await baseExpect.poll(async () => (await stored(page))?.theme.template).toBe(before);
    await baseExpect.poll(async () => (await focused(page)).body).toBe(false);
    await baseExpect(anyPublishButton(page)).toHaveCount(0);

    // "Rückgängig" in the toast brings the new template back (still private).
    await toast(page, p.toast.discarded).getByRole("button", { name: de.app.undo }).click();
    await baseExpect(checked).toHaveAttribute("value", after ?? "");
    await baseExpect.poll(async () => (await stored(page))?.theme.template).toBe(after);
    await baseExpect(shellButton(page, isMobile)).toBeVisible();
  });

  base("the pause shows in both views; hiding a block wins at once, and showing it again waits for a publish", async ({ page, isMobile }) => {
    await signedIn(page);
    await seed(page, [link("l-tickets", "Tickets"), link("l-merch", "Merch")]);

    // Paused while manual is on: a live setting, so the note is there in both views.
    await page.goto("/de/app/settings/visibility");
    await page.getByRole("switch", { name: de.app.visibility.pause }).click();
    await page.goto("/de/app/preview");
    await baseExpect(page.locator("[data-paused-note]")).toBeVisible();
    await segment(page, p.preview.live).click();
    await baseExpect(page.locator("[data-paused-note]")).toBeVisible();
    await page.goto("/de/app/settings/visibility");
    await page.getByRole("switch", { name: de.app.visibility.pause }).click();
    await baseExpect(page.getByRole("switch", { name: de.app.visibility.pause })).not.toBeChecked();

    // Hide wins: off in the editor is gone from Live at once, and is nothing to publish by itself.
    await page.goto("/de/app/editor");
    const tickets = page.getByRole("switch", { name: de.app.editor.visible.replace("{title}", "Tickets") });
    await tickets.click();
    await baseExpect(tickets).toHaveAttribute("aria-checked", "false");
    await page.waitForTimeout(800);
    await baseExpect(anyPublishButton(page)).toHaveCount(0);
    await page.goto("/de/app/preview?show=live");
    await baseExpect(page.getByText("Merch", { exact: true })).toBeVisible();
    await baseExpect(page.getByText("Tickets", { exact: true })).toHaveCount(0);

    // Published while hidden (with another change), the release has it hidden too.
    await addLink(page, "Neuer Link");
    await shellButton(page, isMobile).click();
    await visibleButton(sheet(page), p.sheet.confirm).click();
    await baseExpect(toast(page, p.toast.published.title)).toBeVisible();
    baseExpect((await stored(page))?.release?.page.blocks.find((block) => block.id === "l-tickets")?.visible).toBe(false);

    // Shown again in the editor: that is a change to publish, and Live keeps it hidden until then.
    await tickets.click();
    await baseExpect(tickets).toHaveAttribute("aria-checked", "true");
    await baseExpect(shellButton(page, isMobile)).toBeVisible();
    await page.goto("/de/app/preview?show=live");
    await baseExpect(page.getByText("Neuer Link", { exact: true })).toBeVisible();
    await baseExpect(page.getByText("Tickets", { exact: true })).toHaveCount(0);
    await segment(page, p.preview.changes).click();
    await strip(page).getByRole("button", { name: p.buttonLong, exact: true }).click();
    await visibleButton(sheet(page), p.sheet.confirm).click();
    await baseExpect(toast(page, p.toast.published.title)).toBeVisible();
    await segment(page, p.preview.live).click();
    await baseExpect(page.getByText("Tickets", { exact: true })).toBeVisible();
  });

  base("switching off with private changes asks, then publishes them and turns it off", async ({ page }) => {
    await signedIn(page);
    await seed(page, [link("l-tickets", "Tickets")], [link("l-new", "Neuer Link")]);
    await page.goto("/de/app/settings/publishing");
    const manual = page.locator("#manual-publishing");
    await baseExpect(manual).toHaveAttribute("aria-checked", "true");
    await manual.click();
    const dialog = page.getByRole("alertdialog", { name: p.setting.offTitle });
    await baseExpect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: p.setting.offConfirm, exact: true }).click();
    await baseExpect(dialog).toBeHidden();
    await baseExpect(manual).toHaveAttribute("aria-checked", "false");
    await baseExpect(toast(page, p.toast.off.title)).toBeVisible();
    await baseExpect(anyPublishButton(page)).toHaveCount(0);
    const site = await stored(page);
    baseExpect(site?.release).toBeUndefined();
    baseExpect(site?.page.blocks.map((block) => block.title)).toEqual(["Tickets", "Neuer Link"]);
  });

  for (const locale of ["en", "ar"] as const) {
    base(`axe in ${locale}, light and dark: Settings on and off, the sheet from the shell and from View my page, the discard dialog, Home's notice and offer, the strip`, async ({ page, isMobile }) => {
      base.setTimeout(180_000);
      const m = await signedIn(page, locale);
      const t = m.app.publishing;
      await withoutBookings(page);
      await seed(page, [link("l-tickets", "Tickets")], [link("l-new", "New link")]);

      await page.goto(`/${locale}/app/settings/publishing`);
      await baseExpect(page.locator("#manual-publishing")).toHaveAttribute("aria-checked", "true");
      await axeBoth(page, "settings, on");

      await page.goto(`/${locale}/app`);
      await baseExpect(notice(page).getByRole("heading")).toHaveText(t.notice.title);
      await axeBoth(page, "Home with the notice");

      await page.goto(`/${locale}/app/editor`);
      await shellButton(page, isMobile, m).click();
      await baseExpect(sheet(page)).toBeVisible();
      await axeBoth(page, "the sheet from the editor");
      await visibleButton(sheet(page), t.sheet.discard).click();
      const discard = page.getByRole("alertdialog", { name: t.discard.title });
      await baseExpect(discard).toBeVisible();
      await axeBoth(page, "the discard dialog");
      await page.keyboard.press("Escape");
      await baseExpect(discard).toBeHidden();
      await page.keyboard.press("Escape");
      await baseExpect(sheet(page)).toBeHidden();

      await page.goto(`/${locale}/app/preview`);
      await baseExpect(strip(page)).toBeVisible();
      await axeBoth(page, "View my page with the strip");
      await strip(page).getByRole("button", { name: t.buttonLong, exact: true }).click();
      await baseExpect(sheet(page)).toBeVisible();
      await axeBoth(page, "the sheet from View my page");
      await page.keyboard.press("Escape");
      await baseExpect(sheet(page)).toBeHidden();
      await segment(page, t.preview.live).click();
      await axeBoth(page, "View my page, Live");

      await page.goto(`/${locale}/app/settings/publishing`);
      await page.locator("#manual-publishing").click();
      const off = page.getByRole("alertdialog", { name: t.setting.offTitle });
      await baseExpect(off).toBeVisible();
      await axeBoth(page, "the switch-off question");
      await off.getByRole("button", { name: t.setting.offConfirm, exact: true }).click();
      await baseExpect(page.locator("#manual-publishing")).toHaveAttribute("aria-checked", "false");
      await axeBoth(page, "settings, off");

      await existingAccount(page);
      await page.goto(`/${locale}/app`);
      await baseExpect(page.getByRole("heading", { name: t.intro.title })).toBeVisible();
      await axeBoth(page, "Home with the offer");
    });
  }

  base("the sheet slides in, and not under reduced motion", async ({ page, isMobile }) => {
    await signedIn(page);
    await seed(page, [link("l-tickets", "Tickets")], [link("l-new", "Neuer Link")]);
    await page.goto("/de/app/editor");
    const animation = () => sheet(page).evaluate((element) => getComputedStyle(element).animationName);

    await page.emulateMedia({ reducedMotion: "no-preference" });
    await shellButton(page, isMobile).click();
    await baseExpect(sheet(page)).toBeVisible();
    baseExpect(await animation()).not.toBe("none");
    await page.keyboard.press("Escape");
    await baseExpect(sheet(page)).toBeHidden();

    await page.emulateMedia({ reducedMotion: "reduce" });
    await shellButton(page, isMobile).click();
    await baseExpect(sheet(page)).toBeVisible();
    baseExpect(await animation()).toBe("none");
  });
});

base.describe("manual publishing on a phone (ADR 0098)", () => {
  base.skip(realEnabled, "Demo mode.");
  base.use(PHONE);

  base.beforeEach(async ({ page }, info) => {
    base.skip(info.project.name !== "mobile", "Phone layouts: the mobile project runs them.");
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  base("44 px targets at 390: the top bar's button, the strip's segments and button, the offer's controls", async ({ page }) => {
    await signedIn(page);
    await withoutBookings(page);
    await seed(page, [link("l-tickets", "Tickets")], [link("l-new", "Neuer Link")]);
    await page.goto("/de/app/editor");
    await baseExpect(shellButton(page, true)).toBeVisible();
    const bar = await expectBigTargets(page, "top bar", "header[data-app-hide]", 3);
    baseExpect(bar.some((target) => target.name === p.buttonLong)).toBe(true);

    await page.goto("/de/app/preview");
    await baseExpect(strip(page)).toBeVisible();
    const inStrip = await expectBigTargets(page, "strip", "[data-publish-return]", 3);
    baseExpect(inStrip.map((target) => target.name)).toEqual(baseExpect.arrayContaining([p.preview.changes, p.preview.live, p.buttonLong]));

    await existingAccount(page);
    await page.goto("/de/app");
    const intro = page.locator("section").filter({ has: page.getByRole("heading", { name: p.intro.title }) });
    await baseExpect(intro).toBeVisible();
    // The placeholder card stands in while the offer's chunk loads, its buttons aria-disabled (and so not targets):
    // probe the real one.
    await baseExpect(intro.getByRole("button", { name: p.intro.on, exact: true })).not.toHaveAttribute("aria-disabled", "true");
    await baseExpect(intro.getByRole("button", { name: p.intro.dismiss, exact: true })).not.toHaveAttribute("aria-disabled", "true");
    await intro.evaluate((element) => element.setAttribute("data-probe", ""));
    await expectBigTargets(page, "the offer", "[data-probe]", 2);
  });

  for (const width of [320, 390]) {
    base(`the top bar at ${width} with private changes fits, its back label is whole, its controls are 44 px; also while a save runs`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await signedIn(page);
      await seed(page, [link("l-tickets", "Tickets")], [link("l-new", "Neuer Link")]);
      await page.goto("/de/app/settings/visibility");
      await baseExpect(shellButton(page, true)).toBeVisible();

      const check = async (label: string) => {
        const box = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
        baseExpect(box.scroll, `${label}: no sideways scroll`).toBeLessThanOrEqual(box.inner);
        const back = page.locator("header[data-app-hide] a span.truncate");
        await baseExpect(back).toHaveText(de.app.settings.title);
        const whole = await back.evaluate((element) => element.scrollWidth <= element.clientWidth);
        baseExpect(whole, `${label}: the back label is whole`).toBe(true);
        await expectBigTargets(page, label, "header[data-app-hide]", 3);
      };
      await check("at rest");

      // A save that takes a while: the slot shows the spinner (aria-busy) and the bar still fits.
      await page.evaluate(() => {
        const pause = document.querySelector<HTMLElement>("#main [role=switch]");
        if (!pause) throw new Error("no switch");
        let left = 20;
        const timer = window.setInterval(() => {
          pause.click();
          left -= 1;
          if (left === 0) window.clearInterval(timer);
        }, 150);
      });
      await baseExpect(page.locator("header[data-app-hide] button[aria-busy=true]")).toBeVisible({ timeout: 4000 });
      await check("while saving");
      await baseExpect(page.locator("header[data-app-hide] button[aria-busy=true]")).toHaveCount(0, { timeout: 8000 });
    });
  }

  base("Tab through the paused note and the strip with the privacy notice open: nothing goes under the bar", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await signedIn(page);
    const links = Array.from({ length: 6 }, (_, index) => link(`l-${String(index)}`, `Link ${String(index + 1)}`));
    const video: Block = { id: "v-1", type: "video", title: "Clip", provider: "youtube", url: "https://www.youtube.com/watch?v=aaaaaaaaaaa", poster: { src: "sample:mila-avatar", alt: "" }, visible: true, highlight: false };
    await seed(page, [...links, video], [link("l-x", "Neu")], { visibility: { paused: true } });
    await page.goto("/de/app/preview");
    await baseExpect(strip(page)).toBeVisible();
    await baseExpect(page.locator("[data-paused-note]")).toBeVisible();
    // The owner's preview holds the notice back; the page's own "Privacy settings" opens it.
    await page.evaluate(() => window.dispatchEvent(new Event("linkyo:privacy-open")));
    await baseExpect(page.locator("[data-privacy-notice]")).toBeVisible();
    await page.evaluate(() => window.scrollTo({ top: 0 }));

    const stops: { name: string; overlap: boolean; inStrip: boolean; inNote: boolean }[] = [];
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    for (let index = 0; index < 8; index += 1) {
      await page.keyboard.press("Tab");
      const stop = await page.evaluate(() => {
        const active = document.activeElement;
        const bar = document.querySelector("nav[data-app-hide] > div");
        if (!active || active === document.body || !bar || bar.contains(active)) return null;
        const a = active.getBoundingClientRect();
        const b = bar.getBoundingClientRect();
        return {
          name: (active.getAttribute("aria-label") ?? active.textContent).trim().slice(0, 30),
          overlap: a.bottom > b.top && a.top < b.bottom && a.right > b.left && a.left < b.right,
          inStrip: Boolean(active.closest("[data-publish-return]")),
          inNote: Boolean(active.closest("[data-paused-note]")),
        };
      });
      if (stop) stops.push(stop);
    }
    baseExpect(stops.some((stop) => stop.inStrip)).toBe(true);
    baseExpect(stops.some((stop) => stop.inNote)).toBe(true);
    baseExpect(stops.filter((stop) => stop.overlap)).toEqual([]);
  });

  base("Arabic: the strip and the top bar are mirrored", async ({ page }) => {
    const m = await signedIn(page, "ar");
    await seed(page, [link("l-tickets", "Tickets")], [link("l-new", "New")]);
    await page.goto("/ar/app/preview");
    await baseExpect(strip(page)).toBeVisible();
    const left = (name: string) => segment(page, name).evaluate((element) => element.getBoundingClientRect().left);
    baseExpect(await left(m.app.publishing.preview.changes)).toBeGreaterThan(await left(m.app.publishing.preview.live));

    await page.goto("/ar/app/settings/publishing");
    const back = page.locator("header[data-app-hide] a").first();
    const view = page.locator("header[data-app-hide]").getByRole("link", { name: m.app.viewPage });
    await baseExpect(view).toBeVisible();
    const x = (target: Locator) => target.evaluate((element) => element.getBoundingClientRect().left);
    baseExpect(await x(back)).toBeGreaterThan(await x(view));
    // The publish button sits between search and the view link, on the reading side of the view link.
    baseExpect(await x(shellButton(page, true, m))).toBeGreaterThan(await x(view));
  });
});

// ─── Real accounts ─────────────────────────────────────────────────────────────────────────────

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
// The local stack's publishable key (public by design) unless the run names another.
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH";

const realLink = (id: string, title: string): PageBlock => ({ id, type: "link", title, url: `https://example.com/${id}`, visible: true, highlight: false });

/** A confirmed, onboarded account (de) with these blocks, manual publishing off. */
async function publisher(prefix: string, blocks: PageBlock[]): Promise<RealAccount> {
  const { username, email } = uniqueName(prefix);
  return createRealAccount({ email, username, locale: "de", onboarded: true, page: seedPage(username, "de", { displayName: "Paula Beispiel" }, blocks) });
}

/** The working copy as the database holds it. */
async function working(id: string): Promise<{ blocks: PageBlock[]; updatedAt: string }> {
  const { data, error } = await service().from("sites").select("page, updated_at").eq("profile_id", id).single();
  if (error) throw new Error(error.message);
  return { blocks: (data.page as { blocks: PageBlock[] }).blocks, updatedAt: data.updated_at };
}

/** Another device saves these blocks: the working copy and its version move on. */
async function saveElsewhere(id: string, blocks: PageBlock[]): Promise<void> {
  const db = service();
  const { data, error } = await db.from("sites").select("page").eq("profile_id", id).single();
  if (error) throw new Error(error.message);
  const page = data.page as Record<string, unknown>;
  const { error: updateError } = await db.from("sites").update({ page: toJson({ ...page, blocks }), updated_at: new Date().toISOString() }).eq("profile_id", id);
  if (updateError) throw new Error(updateError.message);
}

/** The published copy's block titles, or null while manual publishing is off. */
async function releaseTitles(id: string): Promise<string[] | null> {
  const { data, error } = await service().from("site_releases").select("page").eq("profile_id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? (data.page as { blocks: PageBlock[] }).blocks.map((block) => ("title" in block ? String(block.title) : block.id)) : null;
}

/** What a visitor gets at /<username> (no cookies). */
const visitor = async (request: APIRequestContext, username: string) => (await request.get(`/${username}`)).text();

const blockSwitch = (page: Page, title: string) => page.getByRole("switch", { name: de.app.editor.visible.replace("{title}", title) });

/** Counts the publish requests the dashboard sends. */
function publishRequests(page: Page): { sent: number } {
  const seen = { sent: 0 };
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/account/publish") seen.sent += 1;
  });
  return seen;
}

/** The native app's own session (as in app-sync-app.spec.ts): a magic-link token verified directly. */
async function appToken(email: string): Promise<string> {
  const { data, error } = await service().auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw new Error(error.message);
  const anon = createClient<Database>(SUPABASE_URL, PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const verified = await anon.auth.verifyOtp({ token_hash: data.properties.hashed_token, type: "magiclink" });
  if (verified.error || !verified.data.session) throw new Error(verified.error?.message ?? "no session");
  return verified.data.session.access_token;
}

/** Publishes from the screen's own button and waits for "Veröffentlicht". */
async function publishNow(page: Page, isMobile: boolean) {
  await shellButton(page, isMobile).click();
  await expect(sheet(page)).toBeVisible();
  await visibleButton(sheet(page), p.sheet.confirm).click();
}

test.describe("manual publishing with real accounts @real", () => {
  test.skip(!realEnabled, "Needs the local Supabase stack with 20261204100000_manual_publishing.sql and NEXT_PUBLIC_MANUAL_PUBLISHING=1 (E2E_SUPABASE=1).");
  test.use({ reducedMotion: "reduce" });

  test.beforeEach(async ({ page }) => {
    // A pasted link asks for its title: answered here, so the server fetches nothing from example.com.
    await page.route("**/api/link-metadata**", (route) => route.fulfill({ json: {} }));
  });

  test("switched on, an edit stays private until Publish, and the very next visit has it @real", async ({ page, request, isMobile }) => {
    const account = await publisher("pub-first", [realLink("old", "Old link")]);
    // A visitor first: the public page is cached now.
    expect(await visitor(request, account.username)).toContain("Old link");
    await signIn(page, account.email, "/de/app/settings/publishing");
    const manual = page.locator("#manual-publishing");
    await expect(manual).toHaveAttribute("aria-checked", "false");
    await manual.click();
    await expect(toast(page, p.toast.on.title)).toBeVisible();
    await expect(manual).toHaveAttribute("aria-checked", "true");
    await expect.poll(() => releaseTitles(account.id)).toEqual(["Old link"]);

    await addLink(page, "New link");
    await expect.poll(async () => (await working(account.id)).blocks.map((block) => ("title" in block ? block.title : ""))).toEqual(["New link", "Old link"]);
    const before = await visitor(request, account.username);
    expect(before).toContain("Old link");
    expect(before).not.toContain("New link");

    await publishNow(page, isMobile);
    await expect(toast(page, p.toast.published.title)).toBeVisible();
    await expect(anyPublishButton(page)).toHaveCount(0);
    expect(await releaseTitles(account.id)).toEqual(["New link", "Old link"]);
    // The very next visit, not a minute later.
    expect(await visitor(request, account.username)).toContain("New link");
  });

  test("changed elsewhere after the dashboard saved: nothing is published, the newer page is loaded @real", async ({ page, request, isMobile }) => {
    const account = await publisher("pub-stale-after", [realLink("old", "Old link")]);
    await seedRelease(account.id);
    await saveElsewhere(account.id, [realLink("new", "New link"), realLink("old", "Old link")]);
    await signIn(page, account.email, "/de/app/editor");
    await expect(shellButton(page, isMobile)).toBeVisible();
    // After the flush, before the server compares versions: another device saves.
    await page.route(
      "**/api/account/publish",
      async (route) => {
        await saveElsewhere(account.id, [realLink("elsewhere", "From elsewhere"), realLink("new", "New link"), realLink("old", "Old link")]);
        await route.fallback();
      },
      { times: 1 },
    );
    await publishNow(page, isMobile);
    await expect(toast(page, p.toast.stale.title)).toBeVisible();
    await expect(toast(page, p.toast.published.title)).toHaveCount(0);
    await expect(blockSwitch(page, "From elsewhere")).toBeVisible();
    expect(await releaseTitles(account.id)).toEqual(["Old link"]);
    expect(await visitor(request, account.username)).not.toContain("New link");
  });

  test("changed elsewhere while a change waits to be saved: only the stale toast, the release stays, the typed change is dropped @real", async ({ page, request, isMobile }) => {
    const account = await publisher("pub-stale-before", [realLink("old", "Old link")]);
    await seedRelease(account.id);
    await saveElsewhere(account.id, [realLink("new", "New link"), realLink("old", "Old link")]);
    await signIn(page, account.email, "/de/app/editor");
    await expect(shellButton(page, isMobile)).toBeVisible();
    const posts = publishRequests(page);

    // Another device saves; this tab has not seen it. A change typed now waits on a slow network.
    await saveElsewhere(account.id, [realLink("elsewhere", "From elsewhere"), realLink("new", "New link"), realLink("old", "Old link")]);
    const held = await delayNextSave(page, 2_500);
    await blockSwitch(page, "Old link").click();
    await expect.poll(() => held.sent).toBe(1);
    await publishNow(page, isMobile);

    await expect(toast(page, p.toast.stale.title)).toBeVisible({ timeout: 15_000 });
    await expect(toast(page, p.toast.published.title)).toHaveCount(0);
    expect(posts.sent).toBe(0);
    expect(await releaseTitles(account.id)).toEqual(["Old link"]);
    const html = await visitor(request, account.username);
    expect(html).toContain("Old link");
    expect(html).not.toContain("New link");
    // The editor shows the other device's version; the typed change is gone.
    await expect(blockSwitch(page, "From elsewhere")).toBeVisible();
    await expect(blockSwitch(page, "Old link")).toBeChecked();
    expect((await working(account.id)).blocks.find((block) => block.id === "old")?.visible).toBe(true);
  });

  test("only the badge changed meanwhile: the publish goes through on the next try, and undo still works @real", async ({ page, isMobile }) => {
    const account = await publisher("pub-badge", [realLink("old", "Old link"), realLink("second", "Second link")]);
    await seedRelease(account.id);
    await signIn(page, account.email, "/de/app/editor");
    // A change made here, so there is something to undo.
    await blockSwitch(page, "Second link").click();
    await saveElsewhere(account.id, (await working(account.id)).blocks);
    await page.reload();
    await addLink(page, "New link");
    await expect.poll(async () => (await working(account.id)).blocks.length).toBe(3);
    await expect(shellButton(page, isMobile)).toBeVisible();

    // The team verifies the account between the dashboard's save and the publish (as admin_set_verified does).
    await page.route(
      "**/api/account/publish",
      async (route) => {
        const db = service();
        await db.from("profiles").update({ verified: true }).eq("id", account.id);
        await db.from("sites").update({ updated_at: new Date().toISOString() }).eq("profile_id", account.id);
        await route.fallback();
      },
      { times: 1 },
    );
    const posts = publishRequests(page);
    await publishNow(page, isMobile);
    await expect(toast(page, p.toast.published.title)).toBeVisible({ timeout: 15_000 });
    await expect(toast(page, p.toast.stale.title)).toHaveCount(0);
    expect(posts.sent).toBe(2);
    expect(await releaseTitles(account.id)).toEqual(["New link", "Old link", "Second link"]);
    // The history is kept: undo takes the new link out again (a private change once more).
    const undo = page.getByRole("button", { name: de.app.undo, exact: true }).locator("visible=true").first();
    await expect(undo).toBeEnabled();
    await undo.click();
    await expect(blockSwitch(page, "New link")).toHaveCount(0);
    await expect(shellButton(page, isMobile)).toBeVisible();
  });

  test("hide wins: a published block switched off is gone from the next visit, and is nothing to publish @real", async ({ page, request }) => {
    const account = await publisher("pub-hide", [realLink("old", "Old link"), realLink("second", "Second link")]);
    await seedRelease(account.id);
    await signIn(page, account.email, "/de/app/editor");
    await blockSwitch(page, "Old link").click();
    await expect.poll(async () => (await working(account.id)).blocks.find((block) => block.id === "old")?.visible).toBe(false);
    const html = await visitor(request, account.username);
    expect(html).toContain("Second link");
    expect(html).not.toContain("Old link");
    await page.waitForTimeout(500);
    await expect(anyPublishButton(page)).toHaveCount(0);
  });

  test("a project renamed in the working copy: the old address answers until Publish, then forwards @real", async ({ page, request, isMobile }) => {
    const project = (slug: string, was?: string[]): PageBlock => ({
      id: "p1",
      type: "project",
      slug,
      ...(was ? { was } : {}),
      title: "Hafenstudie",
      summary: "Eine Serie am Hafen.",
      story: { about: "Zwölf Bilder vom Hafen bei Nacht." },
      visible: true,
      highlight: false,
    });
    const account = await publisher("pub-project", [project("hafen")]);
    await seedRelease(account.id);
    await saveElsewhere(account.id, [project("hafen-nacht", ["hafen"])]);
    const old = await request.get(`/${account.username}/hafen`, { maxRedirects: 0 });
    expect(old.status()).toBe(200);

    await signIn(page, account.email, "/de/app/editor");
    await publishNow(page, isMobile);
    await expect(toast(page, p.toast.published.title)).toBeVisible();
    const moved = await request.get(`/${account.username}/hafen`, { maxRedirects: 0 });
    expect([301, 302, 307, 308]).toContain(moved.status());
    expect(moved.headers().location).toMatch(new RegExp(`/${account.username}/hafen-nacht$`));
  });

  test("the iPhone app's page route says whether a change is public: not while manual publishing is on, yes once it is off @real", async ({ page }) => {
    const account = await publisher("pub-app", [realLink("first", "Erster Link"), realLink("second", "Zweiter Link"), realLink("third", "Dritter Link")]);
    await seedRelease(account.id);
    const token = await appToken(account.email);
    const headers = { authorization: `Bearer ${token}` };
    const on = await page.request.post("/api/app/page", { headers, data: { baseUpdatedAt: (await working(account.id)).updatedAt, ops: [{ op: "remove", id: "third" }] } });
    expect(on.status()).toBe(200);
    expect(await on.json()).toMatchObject({ ok: true, published: false });
    // Visitors still get the published copy.
    expect(await releaseTitles(account.id)).toEqual(["Erster Link", "Zweiter Link", "Dritter Link"]);

    const { error } = await service().from("site_releases").delete().eq("profile_id", account.id);
    expect(error).toBeNull();
    const off = await page.request.post("/api/app/page", { headers, data: { baseUpdatedAt: (await working(account.id)).updatedAt, ops: [{ op: "move", id: "first", to: 1 }] } });
    expect(off.status()).toBe(200);
    expect(await off.json()).toMatchObject({ ok: true, published: true });
  });

  test("the team hides a block that only the published copy has: gone from the page at once @real", async ({ page, request }) => {
    const account = await publisher("pub-team", [realLink("shop", "Mein Laden"), realLink("flagged", "Gefälschte Tickets")]);
    await seedRelease(account.id);
    // The creator already took it out of the working copy, but has not published since.
    await saveElsewhere(account.id, [realLink("shop", "Mein Laden")]);
    expect(await visitor(request, account.username)).toContain("Gefälschte Tickets");

    const boss = await createTeamMember("pub-boss", "owner");
    const reporter = `${uniqueName("reporter").username}@example.com`;
    const filed = await request.post("/api/reports", {
      data: { page: account.username, category: "fraud", explanation: "Der Link verkauft Tickets für ein Konzert, das es nicht gibt.", name: "Kai Beispiel", email: reporter, goodFaith: true, locale: "de" },
    });
    expect(filed.status()).toBe(201);
    const { data: report } = await service().from("reports").select("id").eq("page", account.username).eq("reporter_email", reporter).single();

    await signInTeam(page, boss, "/de/admin/reports");
    await page.waitForURL("**/de/admin/reports");
    const card = page.locator(`[data-report="${report?.id ?? ""}"]`);
    await card.getByRole("button", { name: de.admin.reports.decide }).click();
    const decide = page.getByRole("dialog");
    await decide.getByRole("radio", { name: new RegExp(de.admin.reports.decisions.hide_block) }).check();
    await decide.getByRole("radio", { name: "Gefälschte Tickets" }).check();
    await decide.getByLabel(de.admin.reports.dialog.reason).fill("Der Link verkauft Tickets für ein Konzert, das es nicht gibt (§ 263 StGB).");
    await decide.getByRole("button", { name: de.admin.reports.dialog.confirm }).click();
    await expect(page.getByText(de.admin.reports.toast.done, { exact: true }).first()).toBeVisible();

    // The decision's route drops the cache as it ends; the page is rebuilt on the next visits, long before the minute.
    await expect.poll(() => visitor(request, account.username), { timeout: 10_000 }).not.toContain("Gefälschte Tickets");
    expect(await visitor(request, account.username)).toContain("Mein Laden");
  });
});

/** A slow network on the way there (as in app-sync-app.spec.ts): the next page save waits `ms` before it leaves. */
async function delayNextSave(page: Page, ms: number) {
  const held = { sent: 0 };
  await page.route(
    (url) => url.pathname.endsWith("/rest/v1/sites"),
    async (route) => {
      if (route.request().method() !== "PATCH") {
        await route.fallback();
        return;
      }
      held.sent += 1;
      await new Promise((resolve) => setTimeout(resolve, ms));
      await route.fallback().catch(() => undefined);
    },
    { times: 1 },
  );
  return held;
}
