const { chromium } = require("/home/user/link-prod/node_modules/.pnpm/node_modules/playwright");
const fs = require("fs");
const axe = fs.readFileSync(require.resolve("axe-core", { paths: ["/home/user/link-prod/apps/web", ...fs.readdirSync("/home/user/link-prod/node_modules/.pnpm").filter((d) => d.startsWith("axe-core@")).map((d) => `/home/user/link-prod/node_modules/.pnpm/${d}/node_modules`)] }), "utf8");
const dir = __dirname + "/pictures";
const css = `@font-face{font-family:GeistT;src:url(Geist-Variable.woff2);font-weight:100 900}` + [400, 500, 600, 700].map((w) => `@font-face{font-family:PlexT;src:url(ibm-plex-sans-arabic-arabic-${w}-normal.woff2);font-weight:${w};unicode-range:U+0600-06FF}`).join("");
(async () => {
  const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" }).catch(() => chromium.launch());
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".html"))) for (const w of [320, 390, 768, 1024, 1440, 1920]) for (const scheme of ["light", "dark"]) {
    if (scheme === "dark" && w !== 390) continue;
    const c = await b.newContext({ viewport: { width: w, height: 900 }, reducedMotion: "reduce", colorScheme: scheme });
    const p = await c.newPage();
    await p.goto("file://" + dir + "/" + file);
    await p.addStyleTag({ content: css + `:root{--font-geist-sans:GeistT;--font-plex:PlexT} body,button,input{font-family:${file.includes("-ar") ? "PlexT,GeistT" : "GeistT"},sans-serif!important}` });
    await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(150);
    const r = await p.evaluate(() => {
      const main = document.querySelector("main"); const rtl = document.documentElement.dir === "rtl";
      const cut = [...document.querySelectorAll("main th, main td, main p, main li, main summary, main dt, main dd, footer a")].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline").map((e) => e.textContent.slice(0, 40));
      const starts = [...document.querySelectorAll("header > div, main > section, footer")].map((s) => { const cs = getComputedStyle(s), box = s.getBoundingClientRect(); return Math.round(rtl ? innerWidth - box.right + parseFloat(cs.paddingRight) : box.left + parseFloat(cs.paddingLeft)); });
      return { over: document.documentElement.scrollWidth - document.documentElement.clientWidth, main: Math.round(main.getBoundingClientRect().height), pricing: Math.round(document.querySelector("#pricing")?.getBoundingClientRect().height ?? 0), bookings: Math.round(document.querySelector("#bookings")?.getBoundingClientRect().height ?? 0), cut, starts };
    });
    await p.evaluate(axe);
    const v = await p.evaluate(async () => (await axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((n) => n.html.slice(0, 120)).join(" | ")}`));
    console.log(file, w, scheme, JSON.stringify(r), v.length ? "AXE " + v.join(" ;; ") : "axe 0");
    if (/-(de|ar)\.html/.test(file) && [320, 390, 1440].includes(w)) await p.screenshot({ path: `${dir}/${file.replace(".html", "")}-${w}-${scheme}.png`, fullPage: true });
    await c.close();
  }
  await b.close();
})();
