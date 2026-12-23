// Measures the live home page: height in screens, each section's top and height, the first actions, words.
// Usage: node measure-home.cjs [baseUrl]
const path = "/home/user/link-prod/apps/web/node_modules/@playwright/test";
const { chromium } = require(path);
const fs = require("fs");
const OUT = "/tmp/claude-0/s/479666850261/scratchpad/dspec/shots";
const BASE = process.argv[2] || "https://link-web-one.vercel.app";
(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium", proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined });
  const res = {};
  for (const locale of ["de", "en", "ar"]) {
    for (const [w, h] of [[375, 667], [390, 844], [1440, 900]]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: w < 800, isMobile: w < 800, reducedMotion: "reduce" });
      const page = await ctx.newPage();
      await page.goto(`${BASE}/${locale}`, { waitUntil: "networkidle", timeout: 60000 });
      await page.waitForTimeout(800);
      await page.screenshot({ path: `${OUT}/home-${locale}-${w}-first.png` });
      const total = await page.evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0; y < total; y += h) { await page.evaluate((v) => window.scrollTo(0, v), y); await page.waitForTimeout(250); }
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${OUT}/home-${locale}-${w}-full.png`, fullPage: true });
      const info = await page.evaluate(() => {
        const vis = (e) => { const s = getComputedStyle(e); const r = e.getBoundingClientRect(); return s.visibility !== "hidden" && s.opacity !== "0" && r.width > 1 && r.height > 1; };
        const main = document.querySelector("main");
        const secs = [...main.children].filter((e) => e.tagName !== "SCRIPT").map((e) => { const r = e.getBoundingClientRect(); return { id: e.id || e.getAttribute("aria-labelledby"), top: Math.round(r.top + scrollY), h: Math.round(r.height) }; });
        const foot = document.querySelector("footer").getBoundingClientRect();
        const acts = [...document.querySelectorAll('a[href*="signup"], form button[type=submit], main input')].filter(vis).map((e) => { const r = e.getBoundingClientRect(); return { t: (e.textContent || e.placeholder || "").trim().slice(0, 40), tag: e.tagName, top: Math.round(r.top + scrollY), bottom: Math.round(r.bottom + scrollY) }; });
        const txt = main.innerText;
        return { height: document.documentElement.scrollHeight, secs, footer: { top: Math.round(foot.top + scrollY), h: Math.round(foot.height) }, acts, words: txt.split(/\s+/).length, text: txt, over: document.documentElement.scrollWidth - innerWidth, left: [...document.querySelectorAll("h1,h2,header a[aria-label=Linkyo],footer svg")].filter(vis).map((e) => [e.tagName, (e.textContent || "").slice(0, 24), Math.round(e.getBoundingClientRect().left), Math.round(e.getBoundingClientRect().right)]) };
      });
      const count = (re) => (info.text.match(re) || []).length;
      info.counts = { cookie: count(/cookie|كوكي|ملفات تعريف/gi), card: count(/kreditkarte|credit card|بطاقة/gi), free: count(/kostenlos|\bfree\b|مجان/gi), frankfurt: count(/frankfurt|فرانكفورت/gi), konzept: count(/konzept|concept|تصوّر|مفهوم/gi) };
      fs.writeFileSync(`${OUT}/text-${locale}-${w}.txt`, info.text);
      delete info.text;
      info.screens = +(info.height / h).toFixed(2);
      res[`${locale}-${w}`] = info;
      await ctx.close();
    }
  }
  fs.writeFileSync(`${OUT}/measure.json`, JSON.stringify(res, null, 1));
  for (const [k, v] of Object.entries(res)) { console.log(k, "height", v.height, "screens", v.screens, "words", v.words, "over", v.over, JSON.stringify(v.counts)); console.log("  ", v.secs.map((s) => `${s.id}@${s.top}+${s.h}`).join(" "), "footer", v.footer.top, "+", v.footer.h); console.log("  acts", v.acts.map((a) => `${a.tag}:${a.t}@${a.top}-${a.bottom}`).join(" | ")); }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
