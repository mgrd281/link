// Old and new console strips and empty boxes side by side: node console-shoot.cjs <folder with old-*.html, new-*.html, app.css>
const { chromium } = require("/home/user/link-prod/node_modules/.pnpm/node_modules/playwright-core");
const fs = require("fs"); const dir = process.argv[2]; const css = fs.readFileSync(`${dir}/app.css`, "utf8");
(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  for (const [device, o] of Object.entries({ small: { viewport: { width: 320, height: 900 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, phone: { viewport: { width: 390, height: 900 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, laptop: { viewport: { width: 1280, height: 900 } } })) for (const locale of ["de", "en", "ar"]) {
    const ctx = await browser.newContext({ ...o, reducedMotion: "reduce" }); const got = {};
    for (const which of ["old", "new"]) {
      const page = await ctx.newPage();
      await page.setContent(`<!doctype html><html lang="${locale}" dir="${locale === "ar" ? "rtl" : "ltr"}" data-console data-theme="light"><head><meta name="viewport" content="width=device-width"><style>${css}</style></head><body><div style="max-width:720px">${fs.readFileSync(`${dir}/${which}-${locale}.html`, "utf8")}</div></body></html>`);
      got[which] = {};
      for (const el of await page.locator("[data-name]").all()) { const b = await el.evaluate((e) => { const s = e.querySelector("[role=tablist],[role=radiogroup]") ?? e.querySelector("[data-inner]").firstElementChild; const r = s.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), item: Math.round((s.querySelector("[role=tab],[role=radio]") ?? s).getBoundingClientRect().height), spill: s.querySelector('[role=tab],[role=radio]') ? Math.max(0, ...[...s.children].map((c) => { const range = document.createRange(); range.selectNodeContents(c); return Math.round(range.getBoundingClientRect().width - c.getBoundingClientRect().width); })) : 0, scrolls: s.scrollWidth > s.clientWidth + 1 }; }); got[which][await el.getAttribute("data-name")] = b; }
      got[which].over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      await page.screenshot({ path: `${dir}/${which}-${device}-${locale}.png`, fullPage: true }); await page.close();
    }
    for (const n of Object.keys(got.old)) console.log(device, locale, n, JSON.stringify(got.old[n]), "→", JSON.stringify(got.new[n]));
    await ctx.close();
  }
  await browser.close();
})();
