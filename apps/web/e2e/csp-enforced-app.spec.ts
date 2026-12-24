import { readFile } from "node:fs/promises";

import { expect, test, type Page } from "@playwright/test";

import { enterDemoCode } from "./auth";

/**
 * The policy enforced (H2.2). Demo build, projects `desktop` and `mobile`. No test asks the internet: a platform's
 * picture is answered here, both at its own host (which the pages must not ask) and at our optimizer.
 */

/** A 1 × 1 PNG: what stands in for every picture from somewhere else. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWmMIQAAAABJRU5ErkJggg==", "base64");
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
    await page.goto("/en/admin");
    await page.locator("#team-code").fill("linkyo-team-4827");
    await page.locator("form button[type=submit]").click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Hi");
    await page.goto("/en/admin/creators");
    await expect(page.locator('img[src*="yt3.googleusercontent.com"]').first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(asked.optimized.length).toBeGreaterThan(0);
    expect(asked.direct).toEqual([]);
  });
});
