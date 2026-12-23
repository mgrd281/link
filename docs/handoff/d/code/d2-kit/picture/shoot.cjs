// Compares each sample old against new, pixel by pixel: node shoot.cjs → try/d2-kit/picture/*.png and a table
const { chromium } = require("/home/user/link-prod/node_modules/.pnpm/node_modules/playwright-core");
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const dir = "/tmp/claude-0/s/479666850261/scratchpad/dspec/try/d2-kit/picture";
const css = fs.readFileSync(`${dir}/app.css`, "utf8");
(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  const rows = [];
  for (const [device, o] of Object.entries({ phone: { viewport: { width: 390, height: 900 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, laptop: { viewport: { width: 1280, height: 900 } } })) for (const locale of ["de", "ar"]) for (const theme of ["light", "dark"]) {
    const ctx = await browser.newContext({ ...o, colorScheme: theme, reducedMotion: "reduce" });
    const got = {};
    for (const which of ["old", "new"]) {
      const page = await ctx.newPage();
      await page.setContent(`<!doctype html><html lang="${locale}" dir="${locale === "ar" ? "rtl" : "ltr"}" data-console data-theme="${theme}"><head><meta name="viewport" content="width=device-width"><style>${css}</style></head><body><div style="max-width:640px">${fs.readFileSync(`${dir}/${which}-${locale}.html`, "utf8")}</div></body></html>`);
      got[which] = {};
      for (const el of await page.locator("[data-name]").all()) { const name = await el.getAttribute("data-name"); const box = await el.locator("> [data-inner]").boundingBox(); got[which][name] = { png: await el.screenshot(), h: box.height, w: box.width }; }
      await page.screenshot({ path: `${dir}/${which}-${device}-${locale}-${theme}.png`, fullPage: true });
      await page.close();
    }
    for (const name of Object.keys(got.old)) { const a = got.old[name], b = got.new[name]; const f = `${dir}/cmp-${device}-${locale}-${theme}-${name}`; if (a.png.equals(b.png)) { rows.push([device, locale, theme, name, "same"]); continue; } fs.writeFileSync(`${f}-old.png`, a.png); fs.writeFileSync(`${f}-new.png`, b.png); rows.push([device, locale, theme, name, `height ${a.h} → ${b.h}`, `${f}`]); }
    await ctx.close();
  }
  await browser.close();
  fs.writeFileSync(`${dir}/rows.json`, JSON.stringify(rows));
})();
