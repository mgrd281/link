import { devices, expect, test, type Browser, type Page } from "@playwright/test";

/**
 * A clip on a phone (programme H1): it plays the smaller file beside it (`<key>-phone.mp4`, scripts/clips-phone.sh), a
 * laptop the whole one, and neither asks for the other. No clip is asked for before the page itself has loaded, so it
 * never takes the line from the picture and the words. On /de/p/timo-lacht, whose header is a clip (402 KB, 127 KB on a
 * phone). Demo build, desktop and mobile.
 */

const PATH = "/de/p/timo-lacht";
const PHONE = devices["Pixel 7"];
const LAPTOP = { viewport: { width: 1440, height: 900 } };

interface Load {
  clips: string[];
  /** The clips asked for before the page's `load` event. */
  early: string[];
}

/** Opens the page in a window of its own and keeps every address under /media/motion it asks for. */
async function open(browser: Browser, baseURL: string | undefined, window: typeof PHONE | typeof LAPTOP): Promise<{ page: Page; load: Load }> {
  const context = await browser.newContext({ ...window, ...(baseURL ? { baseURL } : {}) });
  const page = await context.newPage();
  const load: Load = { clips: [], early: [] };
  let loaded = false;
  page.on("load", () => {
    loaded = true;
  });
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (!pathname.startsWith("/media/motion/")) return;
    load.clips.push(pathname);
    if (!loaded) load.early.push(pathname);
  });
  return { page, load };
}

for (const [name, window, own, other] of [
  ["a phone", PHONE, "/media/motion/timo-phone.mp4", "/media/motion/timo.mp4"],
  ["a laptop", LAPTOP, "/media/motion/timo.mp4", "/media/motion/timo-phone.mp4"],
] as const) {
  test(`${name} plays its own file, asked for only once the page has loaded`, async ({ browser, baseURL }) => {
    const { page, load } = await open(browser, baseURL, window);
    // One picture of the page comes late, as on a slow line: the page's `load` waits for it, and so does the clip.
    await page.route(/\/_next\/(image|static\/media)/, async (route) => {
      if (route.request().resourceType() === "image") await new Promise((resolve) => setTimeout(resolve, 1_500));
      await route.continue();
    });
    await page.goto(PATH, { waitUntil: "commit" });
    const clip = page.locator("header video").first();
    await expect(clip).toHaveAttribute("src", own);
    await expect.poll(() => clip.evaluate((video: HTMLVideoElement) => video.paused), { timeout: 15_000 }).toBe(false);
    expect(new Set(load.clips)).toEqual(new Set([own]));
    expect(load.clips).not.toContain(other);
    expect(load.early).toEqual([]);
    expect(await clip.evaluate((video: HTMLVideoElement) => new URL(video.currentSrc).pathname)).toBe(own);
    await page.context().close();
  });
}

test("the play button does not wait for the page: with reduced motion nothing plays until it is pressed", async ({ browser, baseURL }) => {
  const { page, load } = await open(browser, baseURL, PHONE);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(PATH);
  await page.waitForTimeout(800);
  expect(load.clips).toEqual([]);
  const clip = page.locator("header video").first();
  await page.getByRole("button", { name: "Bewegtes Bild abspielen" }).click();
  await expect.poll(() => clip.evaluate((video: HTMLVideoElement) => video.paused)).toBe(false);
  expect(new Set(load.clips)).toEqual(new Set(["/media/motion/timo-phone.mp4"]));
  await page.context().close();
});

test("the page's own HTML names the whole file: a page without script and a link preview read one address", async ({ request }) => {
  const html = await (await request.get(PATH)).text();
  expect(/<video src="([^"]+)"/.exec(html)?.[1]).toBe("/media/motion/timo.mp4");
});
