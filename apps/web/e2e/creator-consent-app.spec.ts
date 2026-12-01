import { randomUUID } from "node:crypto";
import path from "node:path";

import { expect, test, type Locator, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };

/**
 * The external-content choice on creator pages gates what a tap does (leftover 16, ADR
 * 0090-csp-and-limits). On /<locale>/p/nizar (real YouTube videos), in de and ar, on the phone and
 * the laptop:
 *
 * - before any choice, a YouTube card says where its video comes from and one tap, on a button whose
 *   name says YouTube, loads the player; the privacy notice is not there at load and comes once the
 *   visitor scrolls near the videos (audit item 49, ADR 0094);
 * - after "YouTube erlauben", a tap plays;
 * - after "Immer fragen", a tap first turns the card into a plain panel with one button, "Von YouTube
 *   abspielen", and the link "Auf YouTube ansehen" (audit item 23), and only that button loads it;
 * - nothing leaves our origin before that action (the player's address is answered here, so no test
 *   reaches YouTube), and no card says "Der Player lädt hier" any more: a TikTok card is a link that
 *   says what a tap opens.
 *
 * `CONSENT_SHOTS=<dir>` also saves the card in each state.
 */

const SHOTS = process.env.CONSENT_SHOTS ?? "";
const STUB = process.env.E2E_STUB === "1";
const STUB_URL = `http://127.0.0.1:${process.env.STUB_SUPABASE_PORT ?? "55103"}`;
const MESSAGES = { de: de.creator, ar: ar.creator } as const;
type Locale = keyof typeof MESSAGES;

/** A message with its `<bdi>` tags dropped and its values filled in, as the page shows it. */
const words = (message: string, values: Record<string, string> = {}) =>
  Object.entries(values).reduce((text, [key, value]) => text.replaceAll(`{${key}}`, value), message.replace(/<\/?bdi>/g, ""));

/** Answers the player's address here, and keeps every request that left our origin. */
async function watch(page: Page, origin: string): Promise<{ players: string[]; foreign: string[] }> {
  const seen = { players: [] as string[], foreign: [] as string[] };
  await page.route("https://www.youtube-nocookie.com/**", async (route) => {
    seen.players.push(route.request().url());
    await route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>player</title>" });
  });
  page.on("request", (request) => {
    const url = request.url();
    if (/^https?:/.test(url) && new URL(url).origin !== origin && !url.startsWith("https://www.youtube-nocookie.com/")) seen.foreign.push(url);
  });
  return seen;
}

async function open(page: Page, address: string): Promise<void> {
  expect((await page.goto(address))?.status()).toBe(200);
  await page.waitForLoadState("networkidle");
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The first YouTube card: its button is named after YouTube. */
function firstCard(page: Page, locale: Locale): Locator {
  const name = words(MESSAGES[locale].playVideo, { provider: "YouTube", title: "" });
  return page.getByRole("button", { name: new RegExp(`^${escape(name)}`) }).first();
}

async function shot(page: Page, locator: Locator, name: string, project: string): Promise<void> {
  if (!SHOTS) return;
  await locator.scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(SHOTS, `consent-${name}-${project}.png`) });
}

const player = (page: Page) => page.locator('iframe[src^="https://www.youtube-nocookie.com/embed/"]');
const notice = (page: Page, locale: Locale) => page.getByRole("region", { name: MESSAGES[locale].privacyLabel });

/** Scrolls the card into view with a scroll the page notices: the notice waits for both (ADR 0094). */
async function near(page: Page, card: Locator): Promise<void> {
  await card.scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    const before = window.scrollY;
    window.scrollBy({ top: 64, behavior: "instant" });
    if (window.scrollY === before) window.scrollBy({ top: -64, behavior: "instant" });
  });
}

for (const locale of ["de", "ar"] as const) {
  const t = MESSAGES[locale];
  const address = `/${locale}/p/nizar`;

  test.describe(address, () => {
    test("before any choice: the card names YouTube, and one tap loads the player", async ({ page, baseURL }, info) => {
      const seen = await watch(page, new URL(baseURL ?? "").origin);
      await open(page, address);
      // Never at load: the notice waits until the visitor comes near the videos.
      await expect(page.locator("[data-privacy-notice]")).toHaveCount(0);
      const card = firstCard(page, locale);
      await near(page, card);
      await expect(notice(page, locale)).toBeVisible();
      // Where the video comes from, before anything loads: the sentence on a large card, the chip of a small one ("YouTube · 8:05").
      await expect(card).toContainText(new RegExp(`${escape(words(t.loadsFrom, { provider: "YouTube" }))}|YouTube·`));
      await expect(card.locator("bdi").filter({ hasText: "YouTube" }).first()).toBeAttached();
      await shot(page, card, `${locale}-before`, info.project.name);
      expect(seen.players).toEqual([]);
      await expect(player(page)).toHaveCount(0);
      await card.click();
      await expect(player(page)).toHaveCount(1);
      await expect.poll(() => seen.players.length).toBeGreaterThan(0);
      expect(seen.foreign).toEqual([]);
      expect(await page.content()).not.toContain(words(de.creator.noVideo, { provider: "YouTube" }));
    });

    test("after \"Immer fragen\": a tap turns the card into a plain panel, and only \"Von YouTube abspielen\" loads", async ({ page, baseURL }, info) => {
      const seen = await watch(page, new URL(baseURL ?? "").origin);
      await open(page, address);
      const card = firstCard(page, locale);
      await near(page, card);
      await notice(page, locale).getByRole("button", { name: t.privacyEssential }).click();
      await expect(notice(page, locale)).toBeHidden();
      await card.scrollIntoViewIfNeeded();
      await card.click();
      const ask = page.locator("[data-video-ask]");
      await expect(ask).toHaveCount(1);
      // A plain panel: no picture under its words, one button that says where it plays from, the platform's page under it.
      await expect(ask.locator("img")).toHaveCount(0);
      await expect(ask.getByRole("button")).toHaveCount(1);
      await expect(ask.getByRole("link", { name: words(t.askOpen, { provider: "YouTube" }) })).toBeVisible();
      const load = ask.getByRole("button", { name: words(t.askPlay, { provider: "YouTube" }) });
      // Focus moves to the panel's button (the card that was pressed is gone).
      await expect(load).toBeFocused();
      await shot(page, ask, `${locale}-ask`, info.project.name);
      await expect(player(page)).toHaveCount(0);
      expect(seen.players).toEqual([]);
      await load.click();
      await expect(player(page)).toHaveCount(1);
      await expect.poll(() => seen.players.length).toBeGreaterThan(0);
      expect(seen.foreign).toEqual([]);
    });

    test("after \"YouTube erlauben\": a tap plays at once", async ({ page, baseURL }) => {
      const seen = await watch(page, new URL(baseURL ?? "").origin);
      await open(page, address);
      const card = firstCard(page, locale);
      await near(page, card);
      await notice(page, locale).getByRole("button", { name: words(t.privacyAllow, { providers: "YouTube" }) }).click();
      await card.scrollIntoViewIfNeeded();
      // Allowed: the card no longer needs to say when it loads.
      await expect(card.getByText(words(t.loadsFrom, { provider: "YouTube" }), { exact: true })).toHaveCount(0);
      await card.click();
      await expect(page.locator("[data-video-ask]")).toHaveCount(0);
      await expect(player(page)).toHaveCount(1);
      expect(seen.foreign).toEqual([]);
    });
  });
}

test("a TikTok card is a link that says what a tap opens, never \"Der Player lädt hier\"", async ({ page, baseURL }) => {
  const seen = await watch(page, new URL(baseURL ?? "").origin);
  await open(page, "/de/p/lou-ferreira");
  const card = page.getByRole("link", { name: words(de.creator.openTitle, { title: "Get Ready With Me: Gala-Look in 10 Minuten" }) });
  await card.scrollIntoViewIfNeeded();
  // An example's address is no TikTok address: the card says it opens the link, not TikTok.
  await expect(card).toContainText(de.creator.opensLink);
  await expect(card).toHaveAttribute("target", "_blank");
  expect(await page.content()).not.toContain("Der Player lädt hier");
  expect(seen.foreign).toEqual([]);
});

test.describe("a real page under /u (stub)", () => {
  test.skip(!STUB, "Needs the stub build and the Supabase stand-in (E2E_STUB=1).");

  test("a TikTok video opens TikTok; a YouTube address without a video says no player loads", async ({ page, baseURL }) => {
    const id = randomUUID();
    const username = `cn-${randomUUID().replaceAll("-", "").slice(0, 8)}`;
    const poster = { src: "none:", alt: "" };
    const block = (extra: Record<string, unknown>) => ({ visible: true, highlight: false, poster, ...extra });
    const site = {
      profile: { username, displayName: "Mira Feld", bio: "", avatar: { src: "none:", alt: "" }, verified: false, locale: "de" },
      blocks: [
        block({ id: "t1", type: "video", title: "Tanz am Hafen", provider: "tiktok", url: "https://www.tiktok.com/@mirafeld/video/7300000000000000000" }),
        block({ id: "y1", type: "video", title: "Kanal", provider: "youtube", url: "https://www.youtube.com/@mirafeld" }),
      ],
    };
    const seeded = await fetch(`${STUB_URL}/__stub/seed`, {
      method: "POST",
      body: JSON.stringify({
        users: { [id]: { id, email: `${username}@example.com` } },
        profiles: { [id]: { id, username, locale: "de", status: "active", created_at: "2026-11-01T00:00:00Z" } },
        sites: { [id]: { profile_id: id, kind: null, onboarded: true, prepared: null, page: site, theme: { template: "nocturne" }, legal: { name: "", address: "", email: "", phone: "" }, updated_at: "2026-11-20T10:00:00Z" } },
      }),
    });
    expect(seeded.ok).toBe(true);
    const seen = await watch(page, new URL(baseURL ?? "").origin);
    await open(page, `/${username}`);
    const tiktok = page.getByRole("link", { name: words(de.creator.watchOn, { title: "Tanz am Hafen", provider: "TikTok" }) });
    await expect(tiktok).toContainText(words(de.creator.opensOn, { provider: "TikTok" }));
    await expect(tiktok).toHaveAttribute("href", "https://www.tiktok.com/@mirafeld/video/7300000000000000000");
    const channel = page.getByRole("button", { name: words(de.creator.playVideo, { provider: "YouTube", title: "Kanal" }) });
    await channel.click();
    await expect(page.getByRole("status").filter({ hasText: words(de.creator.noVideo, { provider: "YouTube" }) })).toBeVisible();
    await expect(player(page)).toHaveCount(0);
    expect(seen.players).toEqual([]);
    expect(seen.foreign).toEqual([]);
  });
});
