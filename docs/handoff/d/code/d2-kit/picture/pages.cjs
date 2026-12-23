// Pictures of whole pages from one server, for a comparison before/after:
//   node pages.cjs <base url> <folder> <routes.txt> [--state <playwright storage state>] [--schemes light,dark] [--widths 390,1440]
// routes.txt: one path a line; {l} stands for de, en and ar. Then: python3 pages-diff.py <folder before> <folder after>
const { chromium } = (() => {
  for (const name of ["playwright", `${process.env.REPO ?? "/home/user/link-prod"}/node_modules/.pnpm/node_modules/playwright-core`]) try { return require(name); } catch {}
  throw new Error("playwright not found: set REPO to a checkout with its dependencies installed");
})();
const { mkdirSync, readFileSync } = require("node:fs");
const [base, out, list, ...rest] = process.argv.slice(2);
const opt = (name, or) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : or);
const widths = opt("--widths", "390,1440").split(",").map(Number), schemes = opt("--schemes", "light,dark").split(",");
const routes = readFileSync(list, "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).flatMap((l) => (l.includes("{l}") ? ["de", "en", "ar"].map((x) => l.replace("{l}", x)) : [l]));
(async () => {
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium", proxy: base.startsWith("https") && process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined });
  for (const width of widths) for (const colorScheme of schemes) {
    const context = await browser.newContext({ viewport: { width, height: width < 700 ? 844 : 900 }, colorScheme, reducedMotion: "reduce", hasTouch: width < 700, isMobile: width < 700, storageState: opt("--state"), ignoreHTTPSErrors: base.startsWith("https") });
    // One clock on both sides, so "today" and "3 days ago" are the same words.
    await context.clock.setFixedTime(new Date(process.env.NOW ?? "2026-12-23T10:00:00+01:00"));
    const page = await context.newPage();
    for (const route of routes) {
      try {
        await page.goto(base + route, { waitUntil: "load", timeout: 60_000 });
        await page.evaluate(async () => {
          await document.fonts.ready;
          for (let y = 0; y < document.body.scrollHeight; y += innerHeight / 2) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); }
          scrollTo(0, 0);
          await Promise.all([...document.images].filter((i) => !i.complete).map((i) => new Promise((r) => { i.onload = i.onerror = r; setTimeout(r, 5000); })));
        });
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${out}/${route.replace(/[^\w-]+/g, "_").replace(/^_/, "") || "root"}-${width}-${colorScheme}.png`, fullPage: true, animations: "disabled", caret: "hide" });
      } catch (error) { console.log("FAILED", route, width, colorScheme, String(error).split("\n")[0]); }
    }
    await context.close();
  }
  await browser.close();
})();
