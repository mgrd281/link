import type { Page } from "@playwright/test";

/**
 * The page's scripts whose text has a word of `words` (what only the part in question says), from the next one on: held
 * back until `release`, or refused until then. `kept`: the addresses it happened to.
 */
export async function keepBack(page: Page, words: RegExp, how: "hold" | "refuse") {
  let away = true;
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => (release = resolve));
  const kept: string[] = [];
  await page.route("**/_next/static/chunks/*.js", async (route) => {
    const response = await route.fetch().catch(() => null);
    const body = await response?.text().catch(() => null);
    // The page left while the script was on its way (a file fetched ahead often is, when a test ends): nobody waits for it.
    if (!response || typeof body !== "string") return route.abort().catch(() => undefined);
    if (words.test(body) && away) {
      kept.push(route.request().url());
      if (how === "refuse") return route.abort();
      await released;
    }
    return route.fulfill({ response, body }).catch(() => undefined);
  });
  return {
    kept,
    release: () => {
      away = false;
      release();
    },
  };
}

/** The next script whose text has a word of `words`; ask before the page that loads it is opened. */
export const scriptWith = (page: Page, words: RegExp) =>
  page.waitForResponse(async (response) => {
    if (!/\/_next\/static\/chunks\/[^/]+\.js$/.test(new URL(response.url()).pathname)) return false;
    return words.test(await response.text().catch(() => ""));
  });
