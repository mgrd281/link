// How often the visible home page says "Cookie" and "Kreditkarte" once words.mjs is in, and where the left edges sit at 1440.
// The words are swapped in this browser only (GET only).
const { chromium } = require("/home/user/link-prod/apps/web/node_modules/@playwright/test");
const { readFileSync } = require("node:fs");
const ROOT = "/tmp/claude-0/s/479666850261/scratchpad/dspec";
const read = (dir, l) => JSON.parse(readFileSync(dir + "/" + l + ".json", "utf8")).marketing;
const plain = (s) => s.replace(/<\/?bdi>/g, "");
const leaves = (v, path, out) => {
  if (typeof v === "string") out[path] = plain(v);
  else if (v && typeof v === "object") for (const k of Object.keys(v)) leaves(v[k], path ? path + "." + k : k, out);
  return out;
};
(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium", proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined });
  for (const locale of ["de", "en", "ar"]) for (const [w, h] of [[390, 844], [1440, 900]]) {
    const before = leaves(read("/home/user/link-prod/apps/web/src/messages", locale), "", {});
    const after = leaves(read(ROOT + "/try/d3-home/messages", locale), "", {});
    const swap = {};
    for (const k of Object.keys(before)) if (after[k] !== undefined && after[k] !== before[k]) swap[before[k]] = after[k];
    ["free", "privacy", "data"].forEach((k, i) => {
      const old = [2, 1, 0][i];
      swap[before["trust.items." + old + ".title"]] = after["trust.items." + k + ".title"];
      swap[before["trust.items." + old + ".body"]] = after["trust.items." + k + ".body"];
    });
    swap[before["hero.pills.1"]] = after["trust.items.privacy.short"];
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    await page.goto("https://link-web-one.vercel.app/" + locale, { waitUntil: "load", timeout: 60000 });
    // The playground's words come when it comes near.
    await page.locator("#try").scrollIntoViewIfNeeded();
    await page.waitForTimeout(1500);
    const r = await page.evaluate(({ swap, faq }) => {
      const visible = () => document.querySelector("#main").innerText;
      const edges = () => {
        const out = {};
        const logo = document.querySelector("header a[href='/" + document.documentElement.lang + "']") || document.querySelector("header svg");
        out.logo = Math.round(logo.getBoundingClientRect().left);
        for (const s of document.querySelectorAll("#main > section, body footer:last-of-type")) {
          const box = /max-w-content/.test(s.className) ? s : s.querySelector("[class*='max-w-content']") || s;
          const cs = getComputedStyle(box);
          const b = box.getBoundingClientRect();
          out[s.id || s.getAttribute("aria-labelledby") || s.tagName] = Math.round(b.left + parseFloat(cs.paddingLeft));
        }
        return out;
      };
      const was = edges();
      const start = visible();
      const texts = Object.keys(swap).sort((a, b) => b.length - a.length);
      for (const el of document.querySelectorAll("#main *")) {
        if (el.childElementCount > 2) continue;
        const own = el.textContent.trim();
        const hit = texts.find((t) => t === own);
        if (hit) el.textContent = swap[hit];
      }
      for (const n of document.querySelectorAll('#pricing [data-plan="pro"], #pricing [data-plan="service"]')) n.style.display = "none";
      const bill = document.querySelector("#billing-title");
      if (bill) bill.closest("section").style.display = "none";
      [...document.querySelectorAll("#faq details")].forEach((n, i) => { if (i > 4) n.style.display = "none"; else n.querySelector("summary").childNodes[0].textContent = faq[i]; });
      if (innerWidth >= 1280) for (const s of document.querySelectorAll("#main > section, #main > section > div, footer")) if (/max-w-content(\s|$)/.test(s.className)) s.style.maxWidth = "1600px";
      return { start, end: visible(), was, now: edges() };
    }, { swap, faq: Object.keys(after).filter((k) => /^faq\.items\.\w+\.q$/.test(k)).map((k) => after[k]) });
    const n = (t, re) => (t.match(re) || []).length;
    const cookie = /cookie|تعريف ارتباط|تعريف الارتباط/gi, card = /Kreditkarte|credit card|بطاقة ائتمان/gi;
    console.log(locale, w, "cookie", n(r.start, cookie), "->", n(r.end, cookie), "| card", n(r.start, card), "->", n(r.end, card), "|", w === 1440 ? JSON.stringify({ was: r.was, now: r.now }) : "");
    if (n(r.end, cookie) > 2 || n(r.end, card) > 1) for (const line of r.end.split("\n")) if (cookie.test(line) || card.test(line)) console.log("    ", line.slice(0, 140));
    if (locale === "de" && w === 1440) { await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path: ROOT + "/shots/d3-home/proto-wide-de-1440-full.png", fullPage: true }); }
    await ctx.close();
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
