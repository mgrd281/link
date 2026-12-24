import { devices, expect, test, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";

/**
 * A clip on a phone (programme H1): it plays the smaller file beside it (`<key>-phone.mp4`, scripts/clips-phone.sh), a
 * laptop the whole one, and neither asks for the other. No clip is asked for before the page itself has loaded, so it
 * never takes the line from the picture and the words. On /de/p/timo-lacht, whose header is a clip (402 KB, 127 KB on a
 * phone). Demo build, desktop and mobile.
 */

const PATH = "/de/p/timo-lacht";
const PHONE = devices["Pixel 7"];
/** The same phone held sideways: a window wider than a small tablet's, and as low as no other. */
const SIDEWAYS = devices["Pixel 7 landscape"];
const LAPTOP = { viewport: { width: 1440, height: 900 } };

/** Opens the page in a window of its own and keeps every address under /media/motion it asks for. */
async function open(browser: Browser, baseURL: string | undefined, window: BrowserContextOptions): Promise<{ page: Page; clips: string[] }> {
  const context = await browser.newContext({ ...window, ...(baseURL ? { baseURL } : {}) });
  const page = await context.newPage();
  const clips: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/media/motion/")) clips.push(pathname);
  });
  return { page, clips };
}

/** One picture of the page comes late, as on a slow line: the page's `load` waits for it, and so does the clip. */
const lateImages = (page: Page) =>
  page.route(/\/_next\/(image|static\/media)/, async (route) => {
    if (route.request().resourceType() === "image") await new Promise((resolve) => setTimeout(resolve, 1_500));
    await route.continue();
  });

/** The clip of the page's header, once it plays. */
async function playing(page: Page) {
  const clip = page.locator("header video").first();
  await expect.poll(() => clip.evaluate((video: HTMLVideoElement) => video.paused), { timeout: 15_000 }).toBe(false);
  return clip;
}

/**
 * How long after the page's `load` event began each clip was asked for, in ms, by the page's own clock (negative: before
 * it). Not by the order in which the runner hears of both: they can fall into the same millisecond, and it then names the
 * request first.
 */
async function sinceLoad(page: Page): Promise<number[]> {
  const read = () =>
    page.evaluate(() => {
      const [{ loadEventStart: load } = { loadEventStart: 0 }] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
      const clips = performance.getEntriesByType("resource").filter(({ name }) => /^\/media\/motion\/[^/]+\.mp4$/.test(new URL(name).pathname));
      return clips.map(({ startTime }) => startTime - (load === 0 ? Number.POSITIVE_INFINITY : load));
    });
  // The browser lists a file once it has it.
  await expect.poll(async () => (await read()).length, { timeout: 15_000 }).toBeGreaterThan(0);
  return read();
}

for (const [name, window, own, other] of [
  ["a phone", PHONE, "/media/motion/timo-phone.mp4", "/media/motion/timo.mp4"],
  ["a phone held sideways", SIDEWAYS, "/media/motion/timo-phone.mp4", "/media/motion/timo.mp4"],
  ["a laptop", LAPTOP, "/media/motion/timo.mp4", "/media/motion/timo-phone.mp4"],
] as const) {
  test(`${name} plays its own file, asked for only once the page has loaded`, async ({ browser, baseURL }) => {
    const { page, clips } = await open(browser, baseURL, window);
    await lateImages(page);
    await page.goto(PATH, { waitUntil: "commit" });
    await expect(page.locator("header video").first()).toHaveAttribute("src", own);
    const clip = await playing(page);
    expect(new Set(clips)).toEqual(new Set([own]));
    expect(clips).not.toContain(other);
    expect(Math.min(...(await sinceLoad(page)))).toBeGreaterThanOrEqual(0);
    expect(await clip.evaluate((video: HTMLVideoElement) => new URL(video.currentSrc).pathname)).toBe(own);
    await page.context().close();
  });
}

// The control: a page that says at once that it has loaded has its clip asked for early, and the measure sees it.
test("a clip asked for before the page has loaded would be seen", async ({ browser, baseURL }) => {
  const { page } = await open(browser, baseURL, PHONE);
  await page.addInitScript(() => Object.defineProperty(document, "readyState", { get: () => "complete" }));
  await lateImages(page);
  await page.goto(PATH, { waitUntil: "commit" });
  await playing(page);
  await page.waitForLoadState("load");
  expect(Math.min(...(await sinceLoad(page)))).toBeLessThan(0);
  await page.context().close();
});

test("the play button does not wait for the page: with reduced motion nothing plays until it is pressed", async ({ browser, baseURL }) => {
  const { page, clips } = await open(browser, baseURL, PHONE);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(PATH);
  await page.waitForTimeout(800);
  expect(clips).toEqual([]);
  const clip = page.locator("header video").first();
  await page.getByRole("button", { name: "Bewegtes Bild abspielen" }).click();
  await expect.poll(() => clip.evaluate((video: HTMLVideoElement) => video.paused)).toBe(false);
  expect(new Set(clips)).toEqual(new Set(["/media/motion/timo-phone.mp4"]));
  await page.context().close();
});

test("the page's own HTML names the whole file: a page without script and a link preview read one address", async ({ request }) => {
  const html = await (await request.get(PATH)).text();
  expect(/<video src="([^"]+)"/.exec(html)?.[1]).toBe("/media/motion/timo.mp4");
});
