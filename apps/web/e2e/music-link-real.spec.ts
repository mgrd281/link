import { mkdirSync } from "node:fs";
import path from "node:path";

import AxeBuilder from "@axe-core/playwright";
import type { Block } from "@linkyo/blocks";
import type { Locator, Page } from "@playwright/test";
import { createTranslator } from "next-intl";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };
import { toJson } from "../src/lib/supabase/json";

import { createRealAccount, expect, realEnabled, seedPage, service, signIn, test, uniqueName, type RealAccount } from "./real";

/**
 * The smart music link with real accounts (ADR 0123): the local stack, the app's own route (/api/music-links) and the
 * stores' local stand-in (e2e/mocks/music.handler.mjs, started with E2E_MOCKS=1 on MOCK_MUSIC_PORT, default 54396).
 * The server running the tests has every store's base address on that port and the stand-in's dummy keys (see the
 * ADR, "Tests"), so every store is on and nothing reaches a real store.
 *
 * The stand-in's four made-up releases by "Mila Aurel" are fixed and the server keeps answers in memory, so parallel
 * workers may share an answer: every assertion is about what the sheet shows and the test's own account stores.
 *
 * 1. The route: 401 without a session, for the stores (GET) and for a lookup (POST).
 * 2. en, "Nachtstrom" from its Deezer link: the sheet names the five stores it searches and none as off; every other
 *    store by its code (TIDAL, Spotify, Apple), YouTube Music by name ("Please check", not ticked); the cover offered
 *    through our image optimizer, never from the store; Add and Save: the account's page holds the four links, the
 *    title, the date and the cover. A visitor's page (manual publishing off for this account) has the links, draws the
 *    cover only through /_next/image, sets no cookie and loads nothing from another origin. axe on the sheet.
 * 3. en, "Kupferlicht" (only found by name): every row "Please check", none ticked, TIDAL not found; the button only
 *    fills the details. "Leerlauf" (only Deezer has it): no other store, four not found. A Deezer id the stand-in does
 *    not know: "Deezer doesn't know this release" as the field's description.
 * 4. ar (mirrored), "Glasland" from its Apple link, with manual publishing on for the account: codes everywhere, the
 *    kind filled as EP; saved, the visitor still sees the published page without the new links (nothing goes live
 *    before Publish). axe; nothing past the window's edges at 390 px. `MUSIC_SHOTS=<dir>` saves the sheet.
 * 5. Nothing the stand-in received carries a header that could say who asked (address, cookie, referrer), and no
 *    request names a test account.
 *
 * Run (the lead): a build with real accounts, then
 *   E2E_SUPABASE=1 E2E_MOCKS=1 SUPABASE_SECRET_KEY=… MOCK_MUSIC_PORT=54396 \
 *   DEEZER_API_BASE=http://127.0.0.1:54396/deezer ITUNES_API_BASE=http://127.0.0.1:54396/itunes \
 *   SPOTIFY_API_BASE=http://127.0.0.1:54396/spotify/v1 SPOTIFY_ACCOUNTS_BASE=http://127.0.0.1:54396/spotify-accounts \
 *   SPOTIFY_OEMBED_BASE=http://127.0.0.1:54396/spotify-oembed YOUTUBE_API_BASE=http://127.0.0.1:54396/youtube/v3 \
 *   TIDAL_API_BASE=http://127.0.0.1:54396/tidal/v2 TIDAL_AUTH_BASE=http://127.0.0.1:54396/tidal-auth/v1 \
 *   SPOTIFY_CLIENT_ID=mock-spotify-id SPOTIFY_CLIENT_SECRET=mock-spotify-secret YOUTUBE_API_KEY=mock-youtube-key \
 *   TIDAL_CLIENT_ID=mock-tidal-id TIDAL_CLIENT_SECRET=mock-tidal-secret \
 *   pnpm --filter @linkyo/web exec playwright test e2e/music-link-real.spec.ts --project desktop
 */

const MOCK = `http://127.0.0.1:${process.env.MOCK_MUSIC_PORT ?? "54396"}`;
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const SHOTS = process.env.MUSIC_SHOTS ?? "";
const MESSAGES = { de, en, ar } as const;
type Locale = keyof typeof MESSAGES;
const ARTIST = "Mila Aurel";
const STORES = ["Spotify", "Apple Music", "YouTube Music", "Deezer", "TIDAL"];

const lookup = (locale: Locale) => createTranslator({ locale, messages: MESSAGES[locale], namespace: "app.musicLookup" });
type LookupKey = Parameters<ReturnType<typeof lookup>["markup"]>[0];
const said = (locale: Locale, key: LookupKey, values: Record<string, string | number> = {}) => lookup(locale).markup(key, { ...values, bdi: (chunks) => chunks });
/** A list as the browser writes it in `locale` (the panel's own Intl.ListFormat; ICU may differ from Node's). */
const listIn = (page: Page, locale: Locale, names: readonly string[]) =>
  page.evaluate(([language, items]) => new Intl.ListFormat(language, { type: "conjunction" }).format(items), [locale, [...names]] as const);
/** The panel's words as one line, without the isolates around names. */
const panelText = (panel: Locator) => panel.evaluate((root) => root.textContent.replace(/[\u2068\u2069]/g, "").replace(/\s+/g, " "));
/** Names in the panel's sentences sit between U+2068 and U+2069: compared without them. */
const strip = (text: string) => text.replace(/[⁨⁩]/g, "").replace(/\s+/g, " ").trim();

/** A music block as a pasted link leaves it: the placeholder title, one link, no picture. */
const musicBlock = (id: string, locale: Locale, platform: string, url: string) => ({
  id,
  type: "music",
  visible: true,
  highlight: false,
  title: MESSAGES[locale].dashboard.types.music,
  artist: ARTIST,
  kind: "single",
  cover: { src: "none:", alt: "" },
  links: [{ platform, url }],
});

async function account(prefix: string, blocks: readonly Record<string, unknown>[], locale: Locale = "en"): Promise<RealAccount> {
  const { username, email } = uniqueName(prefix);
  return createRealAccount({ email, username, locale, onboarded: true, page: seedPage(username, locale, { displayName: "Mila Aurel" }, blocks as unknown as Block[]) });
}

interface SavedMusic {
  id: string;
  title: string;
  kind: string;
  releaseDate?: string;
  cover: { src: string; alt: string };
  links: { platform: string; url: string }[];
}

/** The account's saved page's block (the working copy). */
async function savedBlock(profileId: string, id: string): Promise<SavedMusic | undefined> {
  const { data, error } = await service().from("sites").select("page").eq("profile_id", profileId).single();
  if (error) throw new Error(`savedBlock: ${error.message}`);
  return (data.page as unknown as { blocks: SavedMusic[] }).blocks.find((block) => block.id === id);
}

async function editSheet(page: Page, locale: Locale, id: string) {
  await page.goto(`/${locale}/app/editor?edit=${id}`);
  const m = MESSAGES[locale];
  const form = page.getByRole("dialog", { name: m.app.edit.editTitle.replace("{type}", m.dashboard.types.music) });
  await expect(form).toBeVisible();
  const panel = form.locator("[data-music-lookup]");
  await expect(panel).toBeVisible();
  return { form, panel };
}

const fieldOf = (panel: Locator, locale: Locale) => panel.getByRole("textbox", { name: MESSAGES[locale].app.musicLookup.field, exact: true });
const rowOf = (panel: Locator, name: string) => panel.getByRole("listitem").filter({ hasText: name });
const boxOf = (row: Locator) => row.getByRole("checkbox");

async function find(panel: Locator, locale: Locale, link?: string) {
  if (link !== undefined) await fieldOf(panel, locale).fill(link);
  await panel.getByRole("button", { name: MESSAGES[locale].app.musicLookup.find, exact: true }).click();
}

const save = async (form: Locator, locale: Locale) => {
  await form.getByRole("button", { name: MESSAGES[locale].app.edit.save, exact: true }).locator("visible=true").first().click();
  await expect(form).toBeHidden();
};

const describedBy = (field: Locator) =>
  field.evaluate((input) =>
    (input.getAttribute("aria-describedby") ?? "")
      .split(/\s+/)
      .filter(Boolean)
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" "),
  );

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  return results.violations.map((violation) => `${violation.id} (${violation.impact ?? ""}): ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`);
}

async function noSidewaysScroll(dialog: Locator, label: string) {
  const found = await dialog.evaluate((sheet) => {
    const width = window.innerWidth;
    const outside = [...sheet.querySelectorAll("*")]
      .filter((element) => element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !element.closest("[aria-hidden=true]"))
      .map((element) => ({ element, box: element.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 1 && (box.left < -1 || box.right > width + 1))
      .map(({ element, box }) => `${element.tagName.toLowerCase()} "${element.textContent.trim().slice(0, 40)}": ${String(Math.round(box.left))}..${String(Math.round(box.right))}`);
    return { page: document.documentElement.scrollWidth, width, outside };
  });
  expect(found.outside, `${label}: past the window's edges`).toEqual([]);
  expect(found.page, `${label}: page`).toBeLessThanOrEqual(found.width);
}

interface MockRequest {
  store: string;
  path: string;
  identifying: string[];
}

async function mockRequests(): Promise<MockRequest[]> {
  const response = await fetch(`${MOCK}/__music/requests`);
  expect(response.status).toBe(200);
  return ((await response.json()) as { requests: MockRequest[] }).requests;
}

/** A visitor's look at the page: its HTML, every request it made, and the cookies it left. */
async function visit(page: Page, username: string, baseURL: string | undefined) {
  const context = await page.context().browser()?.newContext({ baseURL: baseURL ?? "http://localhost:3100" });
  if (!context) throw new Error("no browser");
  const visitor = await context.newPage();
  const seen: URL[] = [];
  visitor.on("request", (request) => {
    if (/^https?:/.test(request.url())) seen.push(new URL(request.url()));
  });
  const response = await visitor.goto(`/${username}`);
  expect(response?.status()).toBe(200);
  await visitor.waitForLoadState("networkidle");
  const html = await visitor.content();
  const cookies = await context.cookies();
  const origin = new URL(visitor.url()).origin;
  await context.close();
  return { html, cookies, outside: seen.filter((url) => url.origin !== origin).map((url) => url.href) };
}

test.describe("the smart music link with real accounts @real", () => {
  test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");
  test.skip(process.env.E2E_MOCKS !== "1", "Needs the local mocks (E2E_MOCKS=1) and the store variables on MOCK_MUSIC_PORT (see the header).");

  test("1. the route answers 401 without a session @real", async ({ page }) => {
    const status = await page.request.get("/api/music-links");
    expect(status.status()).toBe(401);
    const search = await page.request.post("/api/music-links", { data: { url: "https://www.deezer.com/track/900000101" } });
    expect(search.status()).toBe(401);
  });

  test("2. en: Nachtstrom from Deezer: codes everywhere, the cover through our optimizer, saved and on the visitor's page @real", async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    const m = en.app.musicLookup;
    const t = lookup("en");
    const owner = await account("music-a", [musicBlock("mu-1", "en", "deezer", "https://www.deezer.com/track/900000101")]);
    await signIn(page, owner.email, "/en/app");
    await page.waitForURL("**/en/app**");
    const { form, panel } = await editSheet(page, "en", "mu-1");

    // The stores this server searches, none off; no sample.
    const stores = await listIn(page, "en", STORES);
    await expect.poll(() => panelText(panel)).toContain(strip(said("en", "searched", { stores })));
    // No store is named as not set up.
    expect(await panelText(panel)).not.toContain(m.offStores.split("{")[0]?.trim() ?? m.offStores);
    await expect(panel.getByText(m.sample, { exact: true })).toHaveCount(0);
    await expect(fieldOf(panel, "en")).toHaveValue("https://www.deezer.com/track/900000101");

    await find(panel, "en");
    await expect(panel.getByRole("status")).toHaveText(t("resultsCount", { count: 4 }), { timeout: 20_000 });
    await expect(panel.getByRole("listitem")).toHaveCount(5);
    await expect(rowOf(panel, "Deezer").getByText(m.yourLink, { exact: true })).toBeVisible();
    for (const name of ["Spotify", "Apple Music", "TIDAL"]) await expect(boxOf(rowOf(panel, name)), name).toBeChecked();
    await expect(boxOf(rowOf(panel, "YouTube Music"))).not.toBeChecked();
    await expect(rowOf(panel, "YouTube Music").getByText(m.check, { exact: true })).toBeVisible();

    // The cover: offered, drawn by our own optimizer.
    const cover = panel.locator("label").filter({ hasText: strip(said("en", "useCover", { store: "Deezer" })) });
    await expect(cover.getByRole("checkbox")).toBeChecked();
    await expect(cover.locator("img")).toHaveAttribute("src", /^\/_next\/image\?url=https%3A%2F%2Fcdn-images\.dzcdn\.net%2F/);
    expect(await axe(page)).toEqual([]);

    await panel.getByRole("button", { name: t("add", { count: 3 }), exact: true }).click();
    await expect(panel.getByRole("button", { name: m.undo, exact: true })).toBeFocused();
    await save(form, "en");
    await expect.poll(async () => (await savedBlock(owner.id, "mu-1"))?.links.map((link) => link.platform)).toEqual(["deezer", "spotify", "applemusic", "tidal"]);
    const saved = await savedBlock(owner.id, "mu-1");
    expect(saved?.links.map((link) => link.url)).toEqual([
      "https://www.deezer.com/track/900000101",
      "https://open.spotify.com/track/0NachtstromTrack000001",
      "https://music.apple.com/de/album/nachtstrom/1900000100?i=1900000101",
      "https://tidal.com/browse/track/900000101",
    ]);
    expect(saved?.title).toBe("Nachtstrom");
    expect(saved?.releaseDate).toBe("2024-03-01");
    expect(saved?.cover.src).toMatch(/^https:\/\/cdn-images\.dzcdn\.net\//);
    expect(saved?.cover.alt).toBe("");

    // A visitor: the links, the cover only through /_next/image, no cookie, nothing from another origin.
    const visitor = await visit(page, owner.username, baseURL);
    expect(visitor.html).toContain("tidal.com/browse/track/900000101");
    expect(visitor.html).not.toMatch(/(?:src|href)="https:\/\/cdn-images\.dzcdn\.net/);
    expect(visitor.cookies).toEqual([]);
    expect(visitor.outside).toEqual([]);
  });

  test("3. en: only by name, only on Deezer, and a release Deezer does not know @real", async ({ page }) => {
    test.setTimeout(120_000);
    const m = en.app.musicLookup;
    const t = lookup("en");
    const owner = await account("music-b", [musicBlock("mu-2", "en", "deezer", "https://www.deezer.com/track/900000301")]);
    await signIn(page, owner.email, "/en/app");
    await page.waitForURL("**/en/app**");
    const { panel } = await editSheet(page, "en", "mu-2");

    // Kupferlicht: everything by name, nothing ticked; TIDAL (codes only) has nothing.
    await find(panel, "en");
    await expect(panel.getByRole("listitem")).toHaveCount(4, { timeout: 20_000 });
    for (const name of ["Spotify", "Apple Music", "YouTube Music"]) {
      await expect(boxOf(rowOf(panel, name)), name).not.toBeChecked();
      await expect(rowOf(panel, name).getByText(m.check, { exact: true }), name).toBeVisible();
    }
    await expect.poll(() => panelText(panel)).toContain(strip(said("en", "notFound", { stores: "TIDAL" })));
    await expect(panel.getByRole("button", { name: t("add", { count: 0 }), exact: true })).toBeEnabled();

    // Leerlauf: only Deezer has it.
    await find(panel, "en", "https://www.deezer.com/track/900000401");
    await expect(panel.getByRole("status")).toHaveText(t("resultsCount", { count: 0 }), { timeout: 20_000 });
    const missing = await listIn(page, "en", ["Spotify", "Apple Music", "YouTube Music", "TIDAL"]);
    await expect.poll(() => panelText(panel)).toContain(strip(said("en", "notFound", { stores: missing })));

    // An id the stand-in does not know: said as the field's description.
    const field = fieldOf(panel, "en");
    await find(panel, "en", "https://www.deezer.com/track/900009999");
    await expect(field).toHaveAttribute("aria-invalid", "true", { timeout: 20_000 });
    expect(strip(await describedBy(field))).toContain(strip(said("en", "errors.notFound", { store: "Deezer" })));
    expect(await axe(page)).toEqual([]);
  });

  test("4. ar: Glasland from Apple with manual publishing on: codes everywhere, saved, and not live before Publish @real", async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const t = lookup("ar");
    const block = musicBlock("mu-3", "ar", "applemusic", "https://music.apple.com/de/album/glasland/1900000200");
    const owner = await account("music-c", [block], "ar");
    // Manual publishing on for this account (ADR 0098): what visitors see is this published copy.
    const { error } = await service()
      .from("site_releases")
      .insert({ profile_id: owner.id, page: toJson(seedPage(owner.username, "ar", { displayName: "Mila Aurel" }, [block] as unknown as Block[])), theme: toJson({ template: "nocturne" }) });
    if (error) throw new Error(`site_releases: ${error.message}`);

    await signIn(page, owner.email, "/ar/app");
    await page.waitForURL("**/ar/app**");
    const { form, panel } = await editSheet(page, "ar", "mu-3");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await find(panel, "ar");
    await expect(panel.getByRole("listitem")).toHaveCount(5, { timeout: 20_000 });
    for (const name of ["Spotify", "Deezer", "TIDAL"]) await expect(boxOf(rowOf(panel, name)), name).toBeChecked();
    // Store names stay Latin, each in its own isolate.
    await expect(rowOf(panel, "TIDAL").locator("bdi").first()).toHaveText("TIDAL");
    const m = ar.app.musicLookup;
    await expect(panel.getByText(t("fills", { fields: await listIn(page, "ar", [m.fieldNames.title, m.fieldNames.kind, m.fieldNames.releaseDate]) }), { exact: true })).toBeVisible();
    expect(await axe(page)).toEqual([]);
    await noSidewaysScroll(form, "ar Glasland");
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(SHOTS, "music-real-glasland-ar-phone.png") });
    }

    await panel.getByRole("button", { name: t("add", { count: 3 }), exact: true }).click();
    await save(form, "ar");
    await expect.poll(async () => (await savedBlock(owner.id, "mu-3"))?.links.map((link) => link.platform)).toEqual(["applemusic", "spotify", "deezer", "tidal"]);
    const saved = await savedBlock(owner.id, "mu-3");
    expect(saved?.title).toBe("Glasland");
    expect(saved?.kind).toBe("ep");

    // Not live: the visitor still gets the published copy, with only the Apple link.
    const visitor = await visit(page, owner.username, baseURL);
    expect(visitor.html).toContain("music.apple.com/de/album/glasland/1900000200");
    expect(visitor.html).not.toContain("tidal.com/browse/album/900000200");
    expect(visitor.outside).toEqual([]);
  });

  test("5. the stand-in never heard who asked @real", async ({ page }) => {
    // At least one lookup of this run's own, so the log is not empty.
    const owner = await account("music-d", [musicBlock("mu-4", "en", "deezer", "https://www.deezer.com/track/900000401")]);
    await signIn(page, owner.email, "/en/app");
    await page.waitForURL("**/en/app**");
    const { panel } = await editSheet(page, "en", "mu-4");
    await find(panel, "en");
    await expect(panel.getByRole("status")).toHaveText(lookup("en")("resultsCount", { count: 0 }), { timeout: 20_000 });
    const requests = await mockRequests();
    expect(requests.length).toBeGreaterThan(0);
    expect(requests.filter((entry) => entry.identifying.length > 0)).toEqual([]);
    expect(requests.filter((entry) => /music-[abcd]-|@example\.com|10\.\d+\.\d+\.\d+/.test(entry.path))).toEqual([]);
  });
});
