import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";

// Use the web app's pinned browser driver, even when called from the Codex symlink.
const { chromium } = createRequire(new URL("../../../../apps/web/package.json", import.meta.url))(
  "@playwright/test",
);
const [url, out, artwork, controls] = process.argv.slice(2);
assert(
  url && out && artwork && controls,
  "Usage: node frames.mjs <url> <folder> <artwork CSS selector> <control CSS selector>",
);
await mkdir(out, { recursive: true });

function entrances(element) {
  return document
    .getAnimations()
    .filter(
      (a) => a instanceof CSSAnimation && a.timeline === document.timeline && a.effect.target === element,
    );
}

async function capture(page, label) {
  const response = await page.goto(url);
  assert(response?.ok(), `Page returned ${response?.status()}`);
  const art = page.locator(artwork);
  await art.waitFor({ state: "visible" });
  await page.evaluate(() => document.fonts.ready);
  await art.evaluate((element) =>
    Promise.all(Array.from(element.querySelectorAll("img"), (img) => img.decode())),
  );
  const screenshot = (name) => page.screenshot({ path: join(out, `${label}-${name}.png`) });
  const boxes = () =>
    page.locator(controls).evaluateAll((nodes) =>
      nodes.map((node) => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return { x, y, width, height };
      }),
    );

  const resting = await boxes();
  assert(
    resting.length > 0 && resting.every((b) => b.width > 0 && b.height > 0),
    "Expected visible controls",
  );
  const still = await art.evaluateHandle(entrances);
  assert.equal(await still.evaluate((list) => list.length), 0, "A CSS animation runs with reduced motion");
  await screenshot("reduced");

  // Start at rest, then enable motion with the artwork paused. Slow image loading cannot skip the opening frames.
  const scope = `:is(${artwork})`;
  await page.addStyleTag({
    content: `${scope}, ${scope}::before, ${scope}::after { animation-play-state: paused !important; }`,
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const animations = await art.evaluateHandle(entrances);
  const timings = await animations.evaluate((list) =>
    list.map((a) => ({ name: a.animationName, end: a.effect.getComputedTiming().endTime })),
  );
  assert(timings.length, "No CSS entrance found. Select the element that owns the animation.");
  const end = Math.max(...timings.map((item) => item.end));
  assert(end > 0 && end <= 5000, `Expected a finite entrance ending within five seconds, got ${end}ms`);
  for (const [name, fraction] of [
    ["start", 0],
    ["middle", 0.5],
    ["finish", 1],
  ]) {
    await animations.evaluate((list, time) => {
      for (const item of list) item.currentTime = time;
    }, end * fraction);
    await screenshot(name);
    assert.deepEqual(await boxes(), resting, `${label} controls moved during ${name}`);
  }
  console.log(label, timings, "Controls stayed in place.");
}

const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM_PATH });
try {
  for (const [label, width, height] of [
    ["phone", 390, 844],
    ["desktop", 1440, 900],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      isMobile: label === "phone",
      hasTouch: label === "phone",
      reducedMotion: "reduce",
    });
    await capture(page, label);
    await page.close();
  }
} finally {
  await browser.close();
}
