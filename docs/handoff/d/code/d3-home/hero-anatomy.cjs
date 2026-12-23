// Where each part of the phone hero stands today on the live site (GET only).
const { chromium } = require("/home/user/link-prod/apps/web/node_modules/@playwright/test");
const BASE = process.argv[2] || "https://link-web-one.vercel.app";
(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium", proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined });
  for (const locale of ["de", "en", "ar"]) for (const [w, h] of [[320, 568], [360, 740], [375, 667], [390, 844], [768, 1024], [1024, 768]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 800, isMobile: w < 800, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/${locale}`, { waitUntil: "load", timeout: 60000 });
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => {
      const b = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return `${Math.round(r.top + scrollY)}-${Math.round(r.bottom + scrollY)}`; };
      const deck = document.querySelector("[data-deck]");
      return { eyebrow: b(document.querySelector("#hero-title").previousElementSibling), h1: b(document.querySelector("#hero-title")), lead: b(document.querySelector("#hero-title + p")), deck: b(deck), front: b(document.querySelector('[data-slot="front"]')), faces: b(deck.querySelector('[role="tablist"]')), note: b(deck.lastElementChild), cta: b(document.querySelector("#hero-cta")), form: b(document.querySelector("#hero-cta form > div")) };
    });
    console.log(locale, `${w}x${h}`, JSON.stringify(r));
    await ctx.close();
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
