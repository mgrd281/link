import { readFile } from "node:fs/promises";
import path from "node:path";
import { crc32, deflateSync } from "node:zlib";

import { expect, test, type Locator, type Page } from "@playwright/test";

import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };
import { localizedSlugRedirects } from "../src/i18n/pathnames";
import { CSP_ENFORCED, enforcedSources, type CspArea } from "../src/lib/csp-areas";
import { PROXIED_IMAGE_HOSTS } from "../src/features/directions/shared/remote-images";

import { enterDemoCode } from "./auth";
import { collectViolations, expectNone, isEnforced, mark, sameDocument, scrollThrough, sweep } from "./csp";
import { LOCALES } from "./routes";

/**
 * The policy enforced (H2.2). Demo build, projects `desktop` and `mobile`; in WebKit and Firefox as well with
 * E2E_OTHER_BROWSERS=1 (playwright.config.ts). The headers are expected exactly where lib/csp-areas.ts says: with every
 * word `false` this proves that nothing is enforced and that the walks violate nothing; with a word `true` it is the
 * evidence for that area. No test asks the internet: a platform's picture is answered here, both at its own host (which
 * the pages must not ask) and at our optimizer.
 */

// The dashboard's service worker fetches pictures itself, past the answers a test gives them: it is left out here.
// (security-headers-app.spec.ts walks the dashboard with it.)
test.use({ serviceWorkers: "block" });

/**
 * A grey square PNG, 1200 px wide: what stands in for every picture from somewhere else. Not 1 × 1: with `sizes`, the
 * browser divides a picture's width by its density, and a single pixel would count as none.
 */
const chunk = (type: string, data: Buffer): Buffer => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
};
const SIDE = 1200;
const HEADER = Buffer.alloc(13);
HEADER.writeUInt32BE(SIDE, 0);
HEADER.writeUInt32BE(SIDE, 4);
HEADER.set([8, 0, 0, 0, 0], 8);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", HEADER), chunk("IDAT", deflateSync(Buffer.from(Array.from({ length: SIDE }, () => [0, ...Array<number>(SIDE).fill(0x80)]).flat()))), chunk("IEND", Buffer.alloc(0))]);
const PLATFORM = "https://yt3.googleusercontent.com/linkyo-test-photo";

/** Answers the platform's picture (without CORS headers, as a test of the canvas needs) and records who was asked. */
async function platformPictures(page: Page) {
  const direct: string[] = [];
  const optimized: string[] = [];
  await page.route("https://yt3.googleusercontent.com/**", async (route) => {
    direct.push(route.request().url());
    await route.fulfill({ status: 200, contentType: "image/png", body: PNG });
  });
  await page.route("**/_next/image?url=https%3A%2F%2Fyt3.googleusercontent.com**", async (route) => {
    optimized.push(route.request().url());
    await route.fulfill({ status: 200, contentType: "image/png", body: PNG });
  });
  return { direct, optimized };
}

/** A creator's own clip on another host (ADR 0024), answered with one of ours; returns the pages that asked for it. */
const CLIP = "https://cdn.example.com/loop.mp4";
async function ownClip(page: Page): Promise<string[]> {
  const asked: string[] = [];
  const body = await readFile(path.resolve(import.meta.dirname, "../public/media/motion/ware-scannen-phone.mp4"));
  await page.route(CLIP, async (route) => {
    asked.push(new URL(page.url()).pathname);
    await route.fulfill({ status: 200, contentType: "video/mp4", body });
  });
  return asked;
}

async function signUp(page: Page): Promise<string> {
  const name = `csp-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await page.goto(`/en/signup?name=${name}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#signup-email").fill(`${name}@example.com`);
  await page.locator("form button[type=submit]").click();
  await enterDemoCode(page);
  await page.waitForURL("**/en/app/welcome");
  await page.getByRole("button", { name: "Skip for now" }).click();
  await page.waitForURL("**/en/app");
  return name;
}

/** Puts a platform's address where the page's photo is, in the demo's storage. */
const givePlatformPhoto = (page: Page) =>
  page.evaluate((src) => {
    const db = JSON.parse(localStorage.getItem("linkyo.demo.v1") ?? "{}") as { session: { accountId: string }; sites: Record<string, { page: { profile: { avatar: { src: string; alt: string }; hero?: unknown }; blocks: unknown[] } }> };
    const site = db.sites[db.session.accountId];
    if (!site) throw new Error("no site");
    site.page.profile.avatar = { src, alt: "Photo" };
    delete site.page.profile.hero;
    // A block with platform pictures as well: the editor's rows show them.
    site.page.blocks = [{ id: "csp-g", type: "gallery", visible: true, highlight: false, title: "Photos", images: [{ src, alt: "A" }] }];
    localStorage.setItem("linkyo.demo.v1", JSON.stringify(db));
  }, PLATFORM);

/** Lets the page's header move with the creator's own clip, in the demo's storage. */
const giveOwnClip = (page: Page) =>
  page.evaluate((src) => {
    const db = JSON.parse(localStorage.getItem("linkyo.demo.v1") ?? "{}") as { session: { accountId: string }; sites: Record<string, { page: { profile: { motion?: { src: string } } } }> };
    const site = db.sites[db.session.accountId];
    if (!site) throw new Error("no site");
    site.page.profile.motion = { src };
    localStorage.setItem("linkyo.demo.v1", JSON.stringify(db));
  }, CLIP);

/**
 * The clip has come: somebody asked for it, or the player has its bytes. Firefox keeps a clip it has played and does not
 * ask again; one that a policy stops is neither asked for nor there.
 */
const clipCame = async (clip: Locator, asked: readonly string[]) => asked.length > 0 || (await clip.evaluate((video: HTMLVideoElement) => video.readyState > 0));

/** Signs up somebody whose page's header moves with a clip of their own, and says who asked for it. */
async function ownerWithClip(page: Page) {
  await platformPictures(page);
  const asked = await ownClip(page);
  const name = await signUp(page);
  await givePlatformPhoto(page);
  await giveOwnClip(page);
  return { name, asked, clip: page.locator(`video[src="${CLIP}"]`).filter({ visible: true }).first() };
}

/** Logs out in the dashboard. The login may load itself anew: its form is drawn only in the document that stays. */
async function logOut(page: Page): Promise<void> {
  await page.goto("/en/app/settings");
  await page.getByRole("button", { name: "Log out" }).last().click();
  await page.waitForURL("**/en/login?next=*");
  await expect(page.locator("#login-email")).toBeVisible();
}

/** Opens the team area with the demo's code. */
async function openTeam(page: Page): Promise<void> {
  await page.goto("/en/admin");
  await page.locator("#team-code").fill("linkyo-team-4827");
  await page.locator("form button[type=submit]").click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Hi");
}

test.describe("pictures from platforms come through our own address (H2.2)", () => {
  test("the picture for a story can be saved with a photo from another host", async ({ page }) => {
    const asked = await platformPictures(page);
    await signUp(page);
    await givePlatformPhoto(page);
    await page.goto("/en/app");
    await page.getByRole("button", { name: "Image for story & post" }).click();
    const sheet = page.getByRole("dialog", { name: "Your image to share" });
    const download = sheet.getByRole("button", { name: "Download" });
    await expect(download).toBeEnabled();
    const [file] = await Promise.all([page.waitForEvent("download", { timeout: 10_000 }), download.click()]);
    const bytes = await readFile(await file.path());
    // A PNG's signature, then its width in the header: the story picture is 1080 px wide.
    expect(bytes.subarray(1, 4).toString()).toBe("PNG");
    expect(bytes.readUInt32BE(16)).toBe(1080);
    expect(asked.optimized.some((url) => url.includes("w=1920"))).toBe(true);
    expect(asked.direct).toEqual([]);
  });

  test("the dashboard and the console's creators ask only our own address for them", async ({ page }) => {
    const asked = await platformPictures(page);
    await signUp(page);
    await givePlatformPhoto(page);
    for (const path of ["/en/app", "/en/app/editor"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
    }
    await openTeam(page);
    await page.goto("/en/admin/creators");
    await expect(page.locator('img[src*="yt3.googleusercontent.com"]').first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(asked.optimized.length).toBeGreaterThan(0);
    expect(asked.direct).toEqual([]);
  });
});

const REPORT_ONLY = "content-security-policy-report-only";
const ENFORCED = "content-security-policy";
const EVERY: Record<CspArea, boolean> = { website: true, signIn: true, team: true };

/** Real addresses for the `source` patterns of lib/csp-areas.ts. */
const addressesOf = (sources: readonly string[]): string[] =>
  sources.flatMap((source) =>
    (source.startsWith("/:locale(") ? (/\(([^)]*)\)/.exec(source)?.[1] ?? "").split("|").map((locale) => source.replace(/:locale\([^)]*\)/, locale)) : [source]).flatMap((address) =>
      address.endsWith("/:path*") ? [address.replace("/:path*", address.includes("/api/") ? "/verify" : address.includes("/i/") ? "/linkyo" : ""), ...(address.endsWith("/admin/:path*") ? [address.replace(":path*", "customers")] : [])] : [address],
    ),
  );

const OTHER_WORDS = new Set(addressesOf(localizedSlugRedirects().map((redirect) => redirect.source)));

test.describe("the headers", () => {
  test.skip(({ isMobile }) => isMobile, "Headers are the same for a phone.");

  test("both on every address of an area that is on, the report-only one alone everywhere else", async ({ request }) => {
    const on = addressesOf(enforcedSources(CSP_ENFORCED));
    const off = addressesOf(enforcedSources(EVERY)).filter((address) => !on.includes(address));
    for (const address of on.filter((address) => !OTHER_WORDS.has(address))) {
      const headers = (await request.get(address, { maxRedirects: 0 })).headers();
      expect(headers[REPORT_ONLY], address).toBeTruthy();
      expect(headers[ENFORCED], address).toBe(headers[REPORT_ONLY]);
    }
    // A word of another language ("/en/funktionen") is redirected before the header rules are read.
    for (const address of [...off.filter((address) => !OTHER_WORDS.has(address)), "/de/app", "/de/p/ronja-feldkamp", "/u/mira", "/mira", "/de/checkout/pro", "/de/design", "/de/nothing-here", "/api/collect"]) {
      const headers = (await request.get(address, { maxRedirects: 0 })).headers();
      expect(headers[REPORT_ONLY], address).toBeTruthy();
      expect(headers[ENFORCED], address).toBeUndefined();
    }
  });
});

test("it really blocks where its area is on, and nowhere else", async ({ page }) => {
  for (const [address, area] of [["/de", "website"], ["/ar/pricing", "website"], ["/de/login", "signIn"], ["/de/admin", "team"]] as const) {
    await page.goto(address);
    // The team area sends somebody signed out on to the login, inside the same document.
    await expect(page.locator(area === "team" ? "#login-email" : "h1").first()).toBeVisible();
    expect(await isEnforced(page), address).toBe(CSP_ENFORCED[area]);
  }
  // Signed in: signed out, the dashboard's address leads to the login, which is another page.
  await signUp(page);
  for (const address of ["/de/app", "/de/p/ronja-feldkamp"]) {
    await page.goto(address);
    await expect(page.locator("h1").first()).toBeVisible();
    expect(await isEnforced(page), address).toBe(false);
  }
});

/** Presses what a visitor can press without leaving the page, closing whatever opens. */
async function poke(page: Page, selector: string, limit: number): Promise<void> {
  const here = page.url();
  const count = Math.min(await page.locator(selector).count(), limit);
  for (let index = 0; index < count; index++) {
    const control = page.locator(selector).nth(index);
    if (!(await control.isVisible())) continue;
    await control.click({ timeout: 2000 }).catch(() => undefined);
    await page.waitForTimeout(120);
    await page.keyboard.press("Escape");
    if (new URL(page.url()).pathname !== new URL(here).pathname) await page.goto(here);
  }
}

test.describe("the website", () => {
  const PAGES = [...new Set(addressesOf(enforcedSources({ website: true, signIn: false, team: false })))];

  for (const locale of LOCALES) {
    test(`every listed address in ${locale}, with its states`, async ({ page }) => {
      test.setTimeout(400_000);
      const found = await collectViolations(page);
      await platformPictures(page);
      // /service is 404 in a build without payments; an address of another language redirects first.
      for (const address of PAGES.filter((path) => path === `/${locale}` || path.startsWith(`/${locale}/`))) {
        await page.goto(address);
        await scrollThrough(page);
      }
      // The home page: header menus, the search with a name typed, the playground, the deck, the questions.
      await page.goto(`/${locale}`);
      await page.waitForLoadState("networkidle");
      await page.keyboard.press("Control+k");
      await page.keyboard.type("el");
      await page.waitForTimeout(500);
      await page.keyboard.press("Escape");
      await poke(page, "header button", 6);
      await poke(page, "#try [role=tab]", 1);
      await page.locator("#try input:not([type=file]):not([type=radio]):not([type=checkbox]):not([type=color])").first().fill("Juno", { timeout: 10_000 });
      await poke(page, "#try [role=tab], #try [role=radio], #try label", 12);
      await poke(page, 'main [role="tab"]', 10);
      await poke(page, "main summary, main button[aria-expanded]", 6);
      await scrollThrough(page);
      // The gallery: a filter, then a page in the preview's frame.
      await page.goto(`/${locale}/templates`);
      await page.waitForLoadState("networkidle");
      await poke(page, "main button[aria-pressed]", 3);
      await page.locator("#gallery ul button").first().click();
      const frame = page.getByRole("dialog").locator("iframe");
      await expect(frame.contentFrame().locator("h1").first()).toBeVisible();
      await page.keyboard.press("Escape");
      // The forms, sent empty. (The demo's /melden has no form: it names the e-mail way.)
      for (const path of [locale === "de" ? "/kontakt" : "/contact", "/melden"]) {
        await page.goto(`/${locale}${path}`);
        await page.waitForLoadState("networkidle");
        const send = page.locator("main form button[type=submit]").first();
        if (await send.count()) await send.click();
      }
      expectNone(`the website (${locale})`, found);
    });
  }
});

/** The demo's welcome flow, step by step through "Continue", inside one document. */
async function welcome(page: Page): Promise<void> {
  await page.getByText("Music", { exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Your artist name").fill("Juno");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Pick a look" })).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Create my page" }).click();
  await page.getByRole("button", { name: "Go to dashboard" }).click();
  await page.waitForURL("**/en/app");
}

test.describe("sign-up and login", () => {
  test("sign-up with its wishes, a wrong code, the code and every step of the welcome flow; then log-in", async ({ page }) => {
    test.setTimeout(240_000);
    const found = await collectViolations(page);
    for (const query of ["template=pulse&accent=ff7a00&display=Juno", "kind=music&look=nocturne"]) await sweep(page, `/en/signup?${query}`);
    const name = `csp-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    await page.goto(`/en/signup?name=${name}`);
    await page.waitForLoadState("networkidle");
    await mark(page);
    await page.locator("#signup-email").fill(`${name}@example.com`);
    await page.locator("form button[type=submit]").click();
    const shown = page.locator("[id$='-demo'] strong");
    await expect(shown).toHaveText(/^\d{6}$/);
    const code = (await shown.textContent()) ?? "";
    await page.locator('input[autocomplete="one-time-code"]').fill(code === "000000" ? "111111" : "000000");
    await expect(page.getByRole("alert").first()).toBeVisible();
    await page.locator('input[autocomplete="one-time-code"]').fill(code);
    await page.waitForURL("**/en/app/welcome");
    await welcome(page);
    expect(await sameDocument(page)).toBe(true);
    // Out and in again.
    await page.goto("/en/app/settings");
    await page.getByRole("button", { name: "Log out" }).last().click();
    await page.waitForURL("**/en/login?next=*");
    await page.getByLabel("Email").fill(`${name}@example.com`);
    await page.locator("form button[type=submit]").click();
    await enterDemoCode(page);
    await page.waitForURL("**/en/app/settings");
    expectNone("sign-up and log-in", found);
  });
});

/** Signs up, gives the page a platform's photo and a YouTube video, and opens the team area as its owner. */
async function ownerWithVideo(page: Page): Promise<void> {
  await signUp(page);
  await givePlatformPhoto(page);
  await page.evaluate((poster) => {
    const db = JSON.parse(localStorage.getItem("linkyo.demo.v1") ?? "{}") as { session: { accountId: string }; sites: Record<string, { page: { blocks: unknown[] } }> };
    db.sites[db.session.accountId]?.page.blocks.push({ id: "csp-v", type: "video", visible: true, highlight: false, title: "Live", provider: "youtube", url: "https://www.youtube.com/watch?v=aqz-KE-bpKQ", poster: { src: poster, alt: "" } });
    localStorage.setItem("linkyo.demo.v1", JSON.stringify(db));
  }, PLATFORM);
  await openTeam(page);
}

test.describe("the team area", () => {
  test("the gate, a wrong code, and every screen once its heading stands", async ({ page }) => {
    test.setTimeout(400_000);
    const found = await collectViolations(page);
    const asked = await platformPictures(page);
    await page.route("https://www.youtube-nocookie.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>player</title>" }));
    await signUp(page);
    await givePlatformPhoto(page);
    await page.goto("/en/admin");
    await page.locator("#team-code").fill("nope-nope-nope");
    await page.locator("form button[type=submit]").click();
    await expect(page.getByRole("alert").first()).toBeVisible();
    await page.locator("#team-code").fill("linkyo-team-4827");
    await page.locator("form button[type=submit]").click();
    const heading = page.locator("main h1, #main h1").first();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Hi");
    const screen = async (path: string) => {
      await page.goto(`/en/admin${path}`);
      await expect(heading, path).toBeVisible();
      await scrollThrough(page);
    };
    for (const path of ["", "/creators", "/customers", "/subscriptions", "/analytics", "/activity", "/security", "/team", "/templates", "/referrals", "/reports", "/orders", "/bookings"]) await screen(path);
    await screen("/team");
    await poke(page, "main button", 4);
    // One customer, every tab; one creator's editor.
    await screen("/customers");
    // The list's own heading stands until the next screen has come: the address says when it is there.
    await page.locator('main a[href*="/admin/customers/"]').first().click();
    await page.waitForURL("**/en/admin/customers/*");
    await expect(heading).toBeVisible();
    await poke(page, 'main [role="tab"]', 8);
    await screen("/creators");
    const creator = page.locator('main a[href*="/admin/creators/"]').first();
    if (await creator.count()) {
      await creator.click();
      await page.waitForURL("**/en/admin/creators/*");
      await expect(heading).toBeVisible();
      await scrollThrough(page);
      // On into its preview, inside the same document.
      const preview = page.locator('a[href*="/admin/preview/"]:visible').first();
      if (await preview.count()) {
        await mark(page);
        await preview.click();
        await page.waitForURL("**/admin/preview/**");
        await scrollThrough(page);
        expect(await sameDocument(page), "from the editor to its preview").toBe(true);
      }
    }
    // ⌘K with a word typed, and the account menu.
    await screen("");
    await page.keyboard.press("Control+k");
    await page.keyboard.type("cust");
    await page.waitForTimeout(400);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /^Account/ }).locator("visible=true").first().click();
    await page.keyboard.press("Escape");
    // The preview of a prepared page with a real video, its YouTube card tapped.
    await page.goto("/en/admin/preview/nizar");
    await page.getByRole("button", { name: /YouTube/ }).first().click();
    await expect(page.locator('iframe[src^="https://www.youtube-nocookie.com/embed/"]')).toHaveCount(1);
    expect(asked.direct).toEqual([]);
    expectNone("the team area", found);
  });

  test("the console's pictures come from our own address", async ({ page }) => {
    const asked = await platformPictures(page);
    const direct: string[] = [];
    page.on("request", (request) => {
      if ((PROXIED_IMAGE_HOSTS as readonly string[]).includes(new URL(request.url()).hostname)) direct.push(request.url());
    });
    await ownerWithVideo(page);
    await page.goto("/en/admin/creators");
    await expect(page.locator('img[src*="yt3.googleusercontent.com"]').first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(asked.optimized.length).toBeGreaterThan(0);
    expect(direct).toEqual([]);
  });
});

test.describe("from the login into the dashboard, and between documents", () => {
  test("log in, then Home, the editor with a video, Work, the media kit, the share sheets and settings in one document", async ({ page }) => {
    test.setTimeout(240_000);
    const found = await collectViolations(page);
    const asked = await platformPictures(page);
    const name = await signUp(page);
    await givePlatformPhoto(page);
    await logOut(page);
    await page.goto("/de/login");
    await page.waitForLoadState("networkidle");
    await mark(page);
    await page.locator("input[type=email]").fill(`${name}@example.com`);
    await page.locator("form button[type=submit]").click();
    await enterDemoCode(page);
    await page.waitForURL("**/de/app");
    const nav = (href: string) => page.locator(`a[href="${href}"]:visible`).first();
    for (const href of ["/de/app/editor", "/de/app/design", "/de/app"]) {
      if (await nav(href).count()) await nav(href).click();
      else await page.goto(href);
      await page.waitForURL(`**${href}`);
      await scrollThrough(page);
    }
    expect(await sameDocument(page)).toBe(true);
    // The public page as it will be seen, still inside the document that began at the login.
    await nav("/de/app/preview").click();
    await page.waitForURL("**/de/app/preview");
    await scrollThrough(page);
    expect(await sameDocument(page)).toBe(true);
    await page.goBack();
    await page.waitForURL("**/de/app");
    await page.getByRole("button", { name: de.app.share.qr }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("button", { name: de.app.shareImage.open }).first().click();
    const sheet = page.getByRole("dialog", { name: de.app.shareImage.title });
    await expect(sheet.getByRole("button", { name: de.app.shareImage.download })).toBeEnabled();
    const [file] = await Promise.all([page.waitForEvent("download"), sheet.getByRole("button", { name: de.app.shareImage.download }).click()]);
    expect(file.suggestedFilename()).toContain(".png");
    await page.keyboard.press("Escape");
    for (const path of ["/de/app/work", "/de/app/media-kit", "/de/app/settings"]) await sweep(page, path);
    // Every picture in view has arrived (a lazy one out of view has not been asked for).
    const broken = () =>
      page.evaluate(() =>
        [...document.images]
          .filter((image) => {
            const box = image.getBoundingClientRect();
            return image.checkVisibility() && box.width > 0 && box.bottom > 0 && box.top < window.innerHeight && box.right > 0 && box.left < window.innerWidth;
          })
          .filter((image) => image.naturalWidth === 0)
          .map((image) => `${location.pathname} ${image.currentSrc}`),
      );
    for (const path of ["/de/app", "/de/app/editor"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await expect.poll(broken, { message: path }).toEqual([]);
    }
    expect(asked.direct).toEqual([]);
    expectNone("log in and on into the dashboard", found);
  });

  // A creator's own clip (ADR 0024) in the dashboard's preview, whichever way the document came there: it keeps the policy
  // of the page it began on, so the website's has to allow the clip as well.
  const WAYS: readonly [string, CspArea, (page: Page) => Promise<void>][] = [
    ["at the log-in", "signIn", async (page) => {
      await page.goto("/en/login");
      await page.waitForLoadState("networkidle");
      await mark(page);
    }],
    ["on the home page, on through the sign-up to the log-in", "website", async (page) => {
      await page.goto("/en");
      await page.waitForLoadState("networkidle");
      await mark(page);
      await page.locator('a[href^="/en/signup"]:visible').first().click();
      await expect(page.locator("#signup-email")).toBeVisible();
      await page.locator('a[href="/en/login"]:visible').first().click();
    }],
  ];
  for (const [way, area, begin] of WAYS) {
    test(`the owner's own clip plays in the dashboard's preview when the document began ${way}`, async ({ page }) => {
      test.setTimeout(180_000);
      const found = await collectViolations(page);
      const { name, asked, clip } = await ownerWithClip(page);
      await logOut(page);
      await begin(page);
      // The dashboard's own documents only report the clip; what counts is the document that begins here.
      found.length = 0;
      asked.length = 0;
      await page.locator("#login-email").fill(`${name}@example.com`);
      await page.locator("form button[type=submit]").click();
      await enterDemoCode(page);
      await page.waitForURL("**/en/app");
      const seen = async () => {
        await page.locator('a[href="/en/app/preview"]:visible').first().click();
        await page.waitForURL("**/en/app/preview");
        await expect(clip).toBeVisible();
        await expect.poll(() => clipCame(clip, asked), { message: "the clip in the dashboard's preview" }).toBe(true);
        expect(await sameDocument(page)).toBe(true);
        expect(await isEnforced(page)).toBe(CSP_ENFORCED[area]);
        expectNone(`a creator's own clip, the document began ${way}`, found);
      };
      await seen();
      if (area !== "website") return;
      // The same for somebody who is signed in already: the header's way to the dashboard.
      await page.goto("/en");
      await page.waitForLoadState("networkidle");
      await mark(page);
      asked.length = 0;
      await page.locator("[data-header-dashboard]:visible").click();
      await page.waitForURL("**/en/app");
      await seen();
    });
  }

  test("the owner's own clip plays in the team's preview of a prepared page", async ({ page }) => {
    test.setTimeout(180_000);
    const found = await collectViolations(page);
    const { asked, clip } = await ownerWithClip(page);
    await openTeam(page);
    // The owner's page as one the team prepares: its editor, then its preview.
    await page.evaluate(() => {
      const demo = JSON.parse(localStorage.getItem("linkyo.demo.v1") ?? "{}") as { session: { accountId: string }; sites: Record<string, { page: unknown; theme: unknown }> };
      const team = JSON.parse(localStorage.getItem("linkyo.admin.v1") ?? "{}") as { drafts: Record<string, unknown> };
      const site = demo.sites[demo.session.accountId];
      team.drafts["csp-clip"] = { slug: "csp-clip", name: { en: "Juno" }, username: "csp-clip", pages: { en: site?.page }, theme: site?.theme, invites: [], verified: false, status: "draft", createdBy: "kai@example.com", updatedAt: new Date().toISOString() };
      localStorage.setItem("linkyo.admin.v1", JSON.stringify(team));
    });
    found.length = 0;
    await page.goto("/en/admin/creators/csp-clip");
    await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true }).first()).toBeVisible();
    await scrollThrough(page);
    asked.length = 0;
    await page.goto("/en/admin/preview/csp-clip");
    await expect(clip).toBeVisible();
    await expect.poll(() => clipCame(clip, asked), { message: "the clip in the team's preview" }).toBe(true);
    expect(await isEnforced(page)).toBe(CSP_ENFORCED.team);
    expectNone("a creator's own clip in the team area", found);
  });

  test("words that are not saved yet: the browser asks before the team area takes their place", async ({ page }) => {
    await signUp(page);
    await openTeam(page);
    await page.goto("/en/app/settings/legal");
    await page.getByLabel("Full name or company").fill("Mila Aurel");
    await page.locator('a[href="/en/app/settings"]:visible').first().click();
    await page.waitForURL("**/en/app/settings");
    const team = page.locator('a[href="/en/admin"]:visible').first();
    await expect(team).toBeVisible();
    await mark(page);
    const asks = async (answer: "accept" | "dismiss") => {
      const question = page.waitForEvent("dialog", { timeout: 10_000 });
      await Promise.all([question.then(async (dialog) => {
        expect(dialog.type()).toBe("beforeunload");
        await dialog[answer]();
      }), team.click({ noWaitAfter: true })]);
    };
    await asks("dismiss");
    await expect(page).toHaveURL(/\/en\/app\/settings$/);
    expect(await sameDocument(page), "whoever stays keeps the page and the words").toBe(true);
    await page.locator('a[href="/en/app/settings/legal"]:visible').first().click();
    await expect(page.getByLabel("Full name or company")).toHaveValue("Mila Aurel");
    await page.locator('a[href="/en/app/settings"]:visible').first().click();
    await asks("accept");
    await page.waitForURL("**/en/admin");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Hi");
  });

  test("the manage page's address leads on in a new document: its stricter policy ends there", async ({ page }) => {
    // The manage page in a build with bookings, the not-found page without: the booking routes' policy either way.
    await page.goto("/de/termin");
    const home = page.locator('a[href="/de"]:visible').first();
    await expect(home).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(await isEnforced(page)).toBe(true);
    await mark(page);
    await home.click();
    await page.waitForURL("**/de");
    await expect(page.locator("h1").first()).toBeVisible();
    expect(await sameDocument(page)).toBe(false);
    expect(await isEnforced(page)).toBe(CSP_ENFORCED.website);
  });

  test("the team area from the dashboard is always a document of its own, the login after a log-out when its area is on", async ({ page }) => {
    test.setTimeout(120_000);
    const found = await collectViolations(page);
    await signUp(page);
    await page.goto("/de/admin");
    await page.locator("#team-code").fill("linkyo-team-4827");
    await page.locator("form button[type=submit]").click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/^(Hi|Hallo)/);
    // The demo's team session holds for German addresses as well.
    let loads = 0;
    page.on("load", () => (loads += 1));

    await page.goto("/de/app/settings");
    await page.waitForLoadState("networkidle");
    const team = page.locator('a[href="/de/admin"]:visible').first();
    await expect(team).toBeVisible();
    await mark(page);
    loads = 0;
    await team.click();
    await page.waitForURL("**/de/admin");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/^(Hi|Hallo)/);
    await page.waitForLoadState("networkidle");
    expect(await sameDocument(page), "the team area from the dashboard").toBe(false);
    expect(loads).toBe(1);
    expect(await isEnforced(page)).toBe(CSP_ENFORCED.team);

    await page.goto("/de/app/settings");
    await page.waitForLoadState("networkidle");
    await mark(page);
    await page.getByRole("button", { name: de.app.settings.logout }).last().click();
    await page.waitForURL("**/de/login?next=*");
    const address = page.url();
    await expect(page.locator("#login-email")).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(await sameDocument(page), "the login after a log-out").toBe(!CSP_ENFORCED.signIn);
    expect(page.url()).toBe(address);
    expect(await isEnforced(page)).toBe(CSP_ENFORCED.signIn);
    await page.locator("input[type=email]").fill("kai@example.com");
    await expect(page.locator("input[type=email]")).toHaveValue("kai@example.com");

    // From the website to the sign-up nobody loads a page twice.
    await page.goto("/de");
    await page.waitForLoadState("networkidle");
    await mark(page);
    await page.locator('a[href^="/de/signup"]:visible').first().click();
    await page.waitForURL("**/de/signup**");
    await expect(page.locator("#signup-email")).toBeVisible();
    expect(await sameDocument(page), "from the home page to the sign-up").toBe(true);
    expectNone("documents of their own", found);
  });

  for (const [locale, messages] of [["de", de], ["en", en], ["ar", ar]] as const) {
    test(`while the login after a log-out loads itself anew, its title and blocks as high as its form stand there (${locale})`, async ({ page }) => {
      test.skip(!CSP_ENFORCED.signIn, "While sign-in only reports, the login after a log-out stays in the document that is there.");
      const look = () => {
        const box = document.querySelector("#main > div")?.getBoundingClientRect();
        return {
          title: document.getElementById("auth-title")?.textContent ?? null,
          said: document.querySelector("#main [role=status]")?.textContent ?? null,
          form: document.getElementById("login-email") !== null,
          top: Math.round((box?.top ?? 0) + window.scrollY),
          height: Math.round(box?.height ?? 0),
        };
      };
      await signUp(page);
      await page.goto(`/${locale}/app/settings`);
      // What stood in the document when it was left: the browser goes on showing it until the new one can draw, on a slow line for seconds.
      await page.evaluate(`addEventListener("pagehide", () => sessionStorage.setItem("left", JSON.stringify((${look.toString()})())))`);
      await page.getByRole("button", { name: messages.app.settings.logout }).last().click();
      await page.waitForURL(`**/${locale}/login?next=*`);
      await expect(page.locator("#login-email")).toBeVisible();
      const left = JSON.parse((await page.evaluate(() => sessionStorage.getItem("left"))) ?? "null") as ReturnType<typeof look> | null;
      expect(left).toMatchObject({ title: messages.auth.login.title, said: messages.auth.loading, form: false });
      const form = await page.evaluate(look);
      expect(form.height).toBeGreaterThan(200);
      expect({ top: left?.top, height: left?.height }).toEqual({ top: form.top, height: form.height });
    });
  }

  test("a link from the website to a page is a new document without the enforced header, and its video plays", async ({ page }) => {
    const found = await collectViolations(page);
    await page.route("https://www.youtube-nocookie.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>player</title>" }));
    await page.goto("/de/portfolio");
    await page.waitForLoadState("networkidle");
    await mark(page);
    await page.locator('main a[href^="/de/p/"]:visible').first().click();
    await page.waitForURL("**/de/p/**");
    expect(await sameDocument(page)).toBe(false);
    expect(await isEnforced(page)).toBe(false);
    await page.goto("/de/p/nizar");
    await page.getByRole("button", { name: /^Video von YouTube abspielen: / }).first().click();
    await expect(page.locator('iframe[src^="https://www.youtube-nocookie.com/embed/"]')).toHaveCount(1);
    expectNone("from the website to a page", found);
  });
});

