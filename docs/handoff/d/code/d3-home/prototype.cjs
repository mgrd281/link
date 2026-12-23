// The design tried on the live page: the DOM is changed in this browser only (GET only, nothing is sent).
// node prototype.cjs [variant] -> shots/d3-home/proto-*.png and the numbers the contract quotes.
const { chromium } = require("/home/user/link-prod/apps/web/node_modules/@playwright/test");
const { readFileSync } = require("node:fs");
const ROOT = "/tmp/claude-0/s/479666850261/scratchpad/dspec";
const SHOTS = ROOT + "/shots/d3-home";
const BASE = "https://link-web-one.vercel.app";
const LOCALES = ["de", "en", "ar"];
const words = {};
for (const l of LOCALES) words[l] = JSON.parse(readFileSync(ROOT + "/try/d3-home/messages/" + l + ".json", "utf8")).marketing;
const plain = (s) => s.replace(/<\/?bdi>/g, "");

/** Stage A: what is built without an answer. */
const stageA = (m) => {
  const one = (s, r) => (r || document).querySelector(s);
  const all = (s, r) => [...(r || document).querySelectorAll(s)];
  const hide = (n) => { if (n) n.style.display = "none"; };
  // One container for the page from 1280 px.
  if (innerWidth >= 1280) for (const s of all("#main > section, #main > section > div, footer")) if (/max-w-content(\s|$)/.test(s.className)) s.style.maxWidth = "1600px";
  const cards = all("li", one("#trust-title").parentElement);
  ["free", "privacy", "data"].forEach((k, i) => { one("h3", cards[i]).textContent = m.trust[k].title; one("p", cards[i]).textContent = m.trust[k].body; });
  // Pricing: one card and a quiet line.
  const pricing = one("#pricing");
  hide(one('[data-plan="pro"]', pricing));
  hide(one('[data-plan="service"]', pricing));
  hide(one("#billing-title").closest("section"));
  const free = one('[data-plan="free"]', pricing);
  const planned = one('[data-when="planned"]', free);
  if (planned) hide(planned.closest("div.grid"));
  const group = free.parentElement;
  group.style.display = "block";
  group.style.maxWidth = "62rem";
  if (innerWidth >= 768) {
    free.style.gridTemplateColumns = "minmax(0,1fr) minmax(0,1.3fr)";
    free.style.columnGap = "3rem";
    const ul = one("ul", free);
    ul.style.gridColumn = "2";
    ul.style.gridRow = "1 / span 3";
    ul.style.borderTop = "0";
    ul.style.paddingTop = "0";
  }
  const later = document.createElement("div");
  later.style.cssText = "margin-top:1.5rem;display:grid;gap:.25rem;font-size:15px";
  for (const [text, css] of [[m.later, "opacity:.75"], [m.all, "font-weight:600;min-height:44px;display:flex;align-items:center;color:#00454c"]]) {
    const p = document.createElement("p");
    p.textContent = text;
    p.style.cssText = css;
    later.append(p);
  }
  group.append(later);
  // Five questions.
  all("#faq details").forEach((n, i) => {
    if (i > 4) hide(n);
    else one("summary", n).childNodes[0].textContent = m.faq[i];
  });
};
/** After the answers of items 2 and 3: bento, band and the trust list go, the promises stand at the form. */
const after = (m) => {
  const one = (s) => document.querySelector(s);
  for (const n of [one("#features"), one("#portfolio-band"), one("#trust-title").closest("section")]) if (n) n.style.display = "none";
  if (innerWidth >= 1024) return;
  const list = document.createElement("ul");
  list.style.cssText = "display:flex;flex-wrap:wrap;gap:.25rem 1.25rem;padding-inline-start:.25rem;font-size:14px;font-weight:500;opacity:.8";
  for (const s of m.short) { const li = document.createElement("li"); li.textContent = s; list.append(li); }
  one("#hero-cta").append(list);
};
/** Phones: the form right under the sentence, the pages after it. */
const formFirst = () => {
  if (innerWidth >= 1024) return;
  const cta = document.querySelector("#hero-cta");
  const box = cta.parentElement;
  box.insertBefore(cta, box.children[1]);
  box.style.rowGap = "1.75rem";
};
/** The programme's own way: the pages stay in between, the front page cut to a share of the screen. */
const cappedDeck = () => {
  if (innerWidth >= 1024) return;
  document.querySelector("#hero-cta").parentElement.style.rowGap = "1.25rem";
  for (const s of document.querySelectorAll("[data-deck] .mk-deck-screen, [data-deck] .invisible.aspect-phone")) {
    s.style.aspectRatio = "auto";
    s.style.height = "max(7rem, calc(100svh - 38.5rem))";
  }
  document.querySelector("[data-deck]").style.rowGap = ".75rem";
};
const measure = () => {
  const b = (s) => {
    const e = document.querySelector(s);
    if (!e) return null;
    const r = e.getBoundingClientRect();
    return [Math.round(r.top + scrollY), Math.round(r.bottom + scrollY)];
  };
  const edge = (s) => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().left) : null; };
  const height = document.documentElement.scrollHeight;
  return {
    height, screens: +(height / innerHeight).toFixed(2), cta: b("#hero-cta"), deck: b("[data-deck]"), front: b('[data-slot="front"]'), pricing: b("#pricing"),
    lefts: [edge("header a"), edge("#hero-title"), edge("#templates-title"), edge("#try-title"), edge("#features-title"), edge("#faq-title"), edge("#start > *"), edge("#start ~ footer, body footer:last-of-type")],
    overflow: document.documentElement.scrollWidth - innerWidth, main: document.querySelector("#main").innerText,
  };
};
const count = (text, re) => (text.match(re) || []).length;

(async () => {
  const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium", proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined });
  const only = process.argv[2];
  for (const locale of LOCALES) for (const [w, h] of [[320, 568], [360, 740], [375, 667], [390, 844], [768, 1024], [1440, 900]]) {
    const own = words[locale];
    const trust = {};
    for (const k of ["free", "privacy", "data"]) trust[k] = { title: plain(own.trust.items[k].title), body: plain(own.trust.items[k].body) };
    const m = {
      trust, short: Object.values(own.trust.items).map((v) => v.short), faq: Object.values(own.faq.items).map((v) => plain(v.q)), all: own.pricing.all,
      later: plain(own.pricing.later).replace(/\{vat, select, standard19 \{(.*?)\} other \{\}\}/, "$1").replace("{price}", "8,00 €").replace("{start}", "49,00 €"),
    };
    for (const variant of ["A", "A+form", "A+capped", "after"]) {
      if (only && only !== variant) continue;
      if (w === 1440 && (variant === "A+form" || variant === "A+capped")) continue;
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 800, isMobile: w < 800, reducedMotion: "reduce" });
      const page = await ctx.newPage();
      await page.goto(BASE + "/" + locale, { waitUntil: "load", timeout: 60000 });
      await page.waitForTimeout(400);
      await page.evaluate(stageA, m);
      if (variant === "after") await page.evaluate(after, m);
      if (variant === "after" || variant === "A+form") await page.evaluate(formFirst);
      if (variant === "A+capped") await page.evaluate(cappedDeck);
      await page.waitForTimeout(200);
      const r = await page.evaluate(measure);
      const main = r.main;
      delete r.main;
      r.cookie = count(main, /cookie|تعريف ارتباط|تعريف الارتباط/gi);
      r.card = count(main, /Kreditkarte|credit card|بطاقة ائتمان/gi);
      r.words = main.split(/\s+/).length;
      r.fits = r.cta[1] <= h;
      console.log(variant.padEnd(8), locale, w + "x" + h, JSON.stringify(r));
      if (locale !== "en" && [375, 390, 1440].includes(w)) await page.screenshot({ path: SHOTS + "/proto-" + variant.replace("+", "-") + "-" + locale + "-" + w + ".png" });
      if (variant === "A" && locale === "de" && [390, 1440].includes(w)) await (await page.$("#pricing")).screenshot({ path: SHOTS + "/proto-pricing-" + w + ".png" });
      await ctx.close();
    }
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
