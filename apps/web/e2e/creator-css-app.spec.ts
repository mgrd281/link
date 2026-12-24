import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page, type Request } from "@playwright/test";

import { GLOBAL_COPY } from "../src/features/errors/global-copy";

/**
 * A creator's pages load a style sheet of their own (programme H1, app/creator.css and app/b/[key]/booking.css): the
 * page, a project, the media kit and the booking page ask for that sheet and the typefaces, never for the one of the
 * website, the dashboard and the team area, nor for the example pages' own (Chili Massage's modules). What the sheet
 * must hold is held by app/creator-sources.test.ts; here a browser reads what a build really serves.
 *
 * Real addresses need a build with the database stand-in, as in stub-app.spec.ts:
 *
 *   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:$STUB_SUPABASE_PORT … npx next build
 *   node e2e/stub/supabase-stub.mjs &
 *   E2E_STUB=1 … npx playwright test creator-css-app.spec.ts --project=desktop --project=mobile
 */

const STUB = `http://127.0.0.1:${process.env.STUB_SUPABASE_PORT ?? "55103"}`;
const PREVIEWS = path.join(import.meta.dirname, "../src/features/previews");

/** The class names Chili Massage's modules write: a build puts a hash before each ("KRjDwW_bio"). */
const CHILI = new Set(
  readdirSync(PREVIEWS)
    .filter((file) => file.startsWith("chili") && file.endsWith(".module.css"))
    .flatMap((file) => [...readFileSync(path.join(PREVIEWS, file), "utf8").matchAll(/\.([A-Za-z][\w-]*)/g)].map(([, name = ""]) => name)),
);

const base = { visible: true, highlight: false };
const picture = { src: "sample:mila-avatar", alt: "Mila Berg" };
const BLOCKS = [
  { ...base, id: "site", type: "link", title: "Webseite", url: "https://example.com" },
  { ...base, id: "clips", type: "shorts", title: "Kurzfilme", items: [1, 2, 3, 4, 5].map((n) => ({ title: `Kurzfilm ${String(n)}`, url: `https://www.tiktok.com/@mila/video/740000000000000000${String(n)}`, poster: picture })) },
  {
    ...base,
    id: "work",
    type: "project",
    slug: "hafenlicht",
    title: "Hafenlicht",
    summary: "Eine Reihe von Bildern aus dem Hafen.",
    cover: picture,
    story: { about: "Ein Jahr lang jeden Morgen am selben Kai.", problem: "Nebel.", solution: "Geduld.", result: "Zwölf Bilder." },
    pictures: [{ image: picture, caption: "Der Kai am Morgen" }],
  },
];

async function seed(data: Record<string, unknown>): Promise<void> {
  const response = await fetch(`${STUB}/__stub/seed`, { method: "POST", body: JSON.stringify(data) });
  if (!response.ok) throw new Error(`stub seed failed: ${String(response.status)}`);
}

/** A creator with a page, known to the stand-in. */
async function creator(): Promise<string> {
  const id = randomUUID();
  const username = `css-${randomUUID().replaceAll("-", "").slice(0, 8)}`;
  const profile = {
    username,
    displayName: "Mila Berg",
    bio: "Bilder aus Hamburg.",
    avatar: picture,
    verified: false,
    locale: "de",
    mediaKit: { on: true, intro: "Bilder und kurze Filme aus dem Hafen.", topics: ["Film", "Hafen"], email: "mila@example.com" },
  };
  await seed({
    users: { [id]: { id, email: `${username}@example.com` } },
    profiles: { [id]: { id, username, locale: "de", status: "active", created_at: "2026-11-01T00:00:00Z" } },
    sites: { [id]: { profile_id: id, kind: null, onboarded: true, prepared: null, page: { profile, blocks: BLOCKS }, theme: { template: "nocturne" }, legal: {}, updated_at: "2026-11-20T10:00:00Z" } },
  });
  return username;
}

/** The classes of Linkyo's website a sheet has: they all begin with "mk-", and creator pages wear one of them. */
const websiteClasses = (css: string) => [...new Set([...css.matchAll(/\.(mk-[a-z0-9-]+)/g)].map(([, name]) => name))];

/** Every style sheet the browser fetched for the address, by its text. */
async function sheets(page: Page, address: string, status = 200): Promise<string[]> {
  const files = new Map<string, Promise<string>>();
  page.on("response", (response) => {
    if (response.request().resourceType() === "stylesheet" || response.url().split("?")[0]?.endsWith(".css")) files.set(response.url(), response.text());
  });
  const answer = await page.goto(address);
  expect(answer?.status(), address).toBe(status);
  await page.waitForLoadState("networkidle");
  // What a later part of the page may still fetch (a sheet with the error view, an island's own rules) comes on scrolling.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForLoadState("networkidle");
  return Promise.all(files.values());
}

test.describe("the style sheet of a creator's pages (stub)", () => {
  test.skip(process.env.E2E_STUB !== "1", "Needs the stub build and the Supabase stand-in (E2E_STUB=1).");

  test("Chili Massage's modules are known by the names they write", () => {
    expect(CHILI.size).toBeGreaterThan(20);
  });

  // The stand-in has no offer: the booking address says so (a build without bookings: "not found"), in the booking flow's own
  // root layout either way.
  for (const [what, segment, status] of [
    ["the page", "", 200],
    ["a project", "/hafenlicht", 200],
    ["the media kit", "/media-kit", 200],
    ["the booking page", "/termin", process.env.NEXT_PUBLIC_BOOKINGS === "1" ? 200 : 404],
  ] as const) {
    test(`${what} loads the creator's sheet and the typefaces, and no rule of another part of Linkyo`, async ({ page }) => {
      const loaded = await sheets(page, `/${await creator()}${segment}`, status);
      const all = loaded.join("\n");
      // The tokens and the utilities of a creator page are there, once: one sheet of rules, one of typefaces, and the
      // booking flow's few own rules.
      expect(loaded.filter((text) => text.includes("--color-canvas:")).length, "sheets with the tokens").toBe(1);
      expect(all).toContain("font-family:arabicAmiri");
      expect(all).toMatch(/\.bg-creator-bg\{/);
      expect(loaded.length).toBeLessThanOrEqual(segment === "/termin" ? 3 : 2);
      // Nothing of the website …
      expect(websiteClasses(all)).toEqual(["mk-no-scrollbar"]);
      // … and none of the page Chili Massage has for itself.
      const modules = [...all.matchAll(/\.[A-Za-z0-9]{6}_([A-Za-z][\w-]*)/g)].map(([, name = ""]) => name);
      expect(modules.filter((name) => CHILI.has(name))).toEqual([]);
    });
  }

  // The root layout's error page (app/global-error.tsx) comes with every page and stands in the sheets of the one that failed.
  test("when the page cannot be read, Linkyo's error page stands in the creator's sheet, asks for no other and is never seen without it", async ({ page }) => {
    const username = await creator();
    await seed({ missing: [`public_page@${username}`] });
    await page.addInitScript(() => {
      const watch = new MutationObserver(() => {
        const title = document.querySelector("h1");
        if (!title) return;
        Object.assign(window, { __firstSize: getComputedStyle(title).fontSize });
        watch.disconnect();
      });
      watch.observe(document, { childList: true, subtree: true });
    });
    const loaded = await sheets(page, `/${username}`, 500);
    const title = page.getByRole("heading", { level: 1, name: GLOBAL_COPY.de.title });
    await expect(title).toBeVisible();
    // The full screen: Linkyo's logo and two large buttons, the first in the brand's colour.
    await expect(page.getByRole("img", { name: "Linkyo" })).toBeVisible();
    const retry = page.getByRole("button", { name: GLOBAL_COPY.de.retry });
    expect((await retry.boundingBox())?.height).toBeCloseTo(56, 1);
    expect(await retry.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
    expect(loaded.length, "the creator's sheet and the typefaces, as on a page that works").toBe(2);
    expect(websiteClasses(loaded.join("\n"))).toEqual(["mk-no-scrollbar"]);
    // Its own words in the size and the face of the tokens, from the first moment on.
    const size = await title.evaluate((element) => getComputedStyle(element).fontSize);
    expect(Number.parseFloat(size)).toBeGreaterThan(20);
    expect(await page.evaluate(() => (window as unknown as { __firstSize: string }).__firstSize)).toBe(size);
    expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/^"?geist/i);
    // A second failure, after "try again", looks the same.
    const asked = page.waitForResponse((response) => new URL(response.url()).pathname === `/${username}`);
    await retry.click();
    expect((await asked).status()).toBe(500);
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("img", { name: "Linkyo" })).toBeVisible();
    // Asked until it holds: the page may still be on its way to the second answer.
    await expect(title).toHaveCSS("font-size", size);
  });

  // The files of that page's full screen can be refused as well (a visitor just gone offline, a file of an older release):
  // the same words then stand in the page's own style, never as a browser draws a page without one.
  test("when the error page's own files are refused too, its words stand in the style of the page that failed", async ({ page }) => {
    const works = await creator();
    const broken = await creator();
    await seed({ missing: [`public_page@${broken}`] });
    const known = new Set<string>();
    const learn = (request: Request) => known.add(new URL(request.url()).pathname);
    page.on("request", learn);
    await page.goto(`/${works}`);
    await page.waitForLoadState("networkidle");
    page.off("request", learn);
    const refused: string[] = [];
    await page.route("**/_next/static/**", (route) => {
      const { pathname } = new URL(route.request().url());
      if (known.has(pathname)) return route.continue();
      refused.push(pathname);
      return route.abort();
    });
    expect((await page.goto(`/${broken}`))?.status()).toBe(500);
    const title = page.getByRole("heading", { level: 1, name: GLOBAL_COPY.de.title });
    await expect(title).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(refused.length, "files only the error page's full screen asks for").toBeGreaterThan(0);

    const retry = page.getByRole("button", { name: GLOBAL_COPY.de.retry });
    const home = page.getByRole("link", { name: GLOBAL_COPY.de.home });
    // Linkyo's face or, without its file, the system's; a heading in a size of the tokens; fingers' targets; no line under a link.
    expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/geist.*system-ui/i);
    const size = await title.evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));
    expect(size).toBeGreaterThan(20);
    expect(size).toBeLessThan(30);
    for (const control of [retry, home]) expect((await control.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    expect(await home.evaluate((element) => getComputedStyle(element).textDecorationLine)).toBe("none");
    expect(await retry.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
  });

  test("a sideways row of clips has no scrollbar", async ({ page }) => {
    await page.goto(`/${await creator()}`);
    const rail = page.locator(".mk-no-scrollbar").first();
    await expect(rail).toBeVisible();
    expect(await rail.evaluate((element) => getComputedStyle(element).scrollbarWidth)).toBe("none");
    expect(await rail.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  });
});
