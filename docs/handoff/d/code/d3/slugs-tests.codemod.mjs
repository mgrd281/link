#!/usr/bin/env node
/* eslint-disable no-console -- a command-line tool prints its result. */
/**
 * Programme D3.10, the localized slugs in the tests: unit tests and Playwright specs. Same rules as slugs.codemod.mjs:
 * exact texts, counted; nothing is written unless every one of them is there. Never opens a file of Chili Massage.
 *
 *   node slugs-tests.codemod.mjs <apps/web folder> [--check]
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const [root, flag] = process.argv.slice(2);
if (!root) throw new Error("usage: slugs-tests.codemod.mjs <apps/web folder> [--check]");

const E2E_IMPORT = 'import { sitePath } from "../src/i18n/pathnames";\n';
const before = (line) => [line, `${E2E_IMPORT}${line}`];
const AR_JSON = 'import ar from "../src/messages/ar.json" with { type: "json" };\n';

/** Literal addresses (`"/en/hilfe"`, `/ar/funktionen#x`) in these files are replaced by the table, however many there are. */
const LITERAL = ["e2e/home.spec.ts", "e2e/icons-rtl-app.spec.ts", "e2e/visibility-app.spec.ts", "e2e/site-pages-app.spec.ts", "e2e/bookings-site-real-app.spec.ts", "src/features/errors/global-error.test.ts", "src/features/app-mode/route.test.ts"];
const WORDS = { funktionen: "features", hilfe: "help", kontakt: "contact", "ueber-uns": "about", sicherheit: "security" };

const EDITS = {
  "src/lib/seo.test.ts": [
    ['import { routing } from "@/i18n/routing";\n', 'import { sitePath } from "@/i18n/pathnames";\nimport { routing } from "@/i18n/routing";\n'],
    ["new URL(`/${locale}${path}`, base).toString());\n        expect(entry,", "new URL(`/${locale}${sitePath(locale, path)}`, base).toString());\n        expect(entry,"],
    ["`${locale}${path} → ${code}`).toBe(new URL(`/${code}${path}`, base).toString())", "`${locale}${path} → ${code}`).toBe(new URL(`/${code}${sitePath(code, path)}`, base).toString())"],
    ["expect(urls).toContain(new URL(`/${locale}${path}`, base).toString());\n  });", "expect(urls).toContain(new URL(`/${locale}${sitePath(locale, path)}`, base).toString());\n    expect(urls).toContain(\"https://linkyo.example/en/features\");\n    expect(urls.filter((url) => /\\/(?:en|ar)\\/(?:funktionen|hilfe|kontakt|ueber-uns|sicherheit)$/.test(url))).toEqual([]);\n  });"],
  ],
  "src/features/help/search.test.ts": [
    ['import ar from "@/messages/ar.json";\n', 'import { sitePath } from "@/i18n/pathnames";\nimport { routing } from "@/i18n/routing";\nimport ar from "@/messages/ar.json";\n'],
    ['expect(helpHref("ar", "statistik")).toBe("/ar/hilfe#statistik");\n    expect(helpHref("de")).toBe("/de/hilfe");\n', 'expect(helpHref("ar", "statistik")).toBe("/ar/help#statistik");\n    expect(helpHref("de")).toBe("/de/hilfe");\n    // href.ts writes the page\'s word itself (Home\'s first load); the table is i18n/pathnames.ts.\n    for (const locale of routing.locales) expect(helpHref(locale, "impressum")).toBe(`/${locale}${sitePath(locale, "/hilfe#impressum")}`);\n'],
  ],
  "src/features/app/routes.test.ts": [['expect(helpLink("ar")).toBe("/hilfe");', 'expect(helpLink("ar")).toBe("/help");']],
  "e2e/site-pages-app.spec.ts": [
    before(AR_JSON),
    ["await page.goto(`/${locale}${path}`);\n      expect(response?.status(), path).toBe(200);", "await page.goto(`/${locale}${sitePath(locale, path)}`);\n      expect(response?.status(), path).toBe(200);\n      // The address the site links to is the page's own: no redirect on the way.\n      expect(response?.request().redirectedFrom(), path).toBeNull();"],
    ["new RegExp(`/${locale}${path}$`)", "new RegExp(`/${locale}${sitePath(locale, path)}$`)"],
    ["page.goto(`/${locale}/hilfe`)", 'page.goto(`/${locale}${sitePath(locale, "/hilfe")}`)'],
    ["`/${locale}/kontakt`", '`/${locale}${sitePath(locale, "/kontakt")}`'],
    ["page.goto(`/${locale}/sicherheit`)", 'page.goto(`/${locale}${sitePath(locale, "/sicherheit")}`)'],
  ],
  "e2e/app-mode-app.spec.ts": [
    before(AR_JSON),
    ["(?:app(?:\\/.*)?|hilfe|kontakt|melden|impressum|datenschutz|sicherheit|login|signup)", "(?:app(?:\\/.*)?|hilfe|help|kontakt|contact|melden|impressum|datenschutz|sicherheit|security|login|signup)"],
    ["await page.goto(`/${locale}${address}`);\n        await expect(page.locator(\"h1\").first()).toBeVisible();\n        await expect(page.locator(\"header[data-app-hide]\")", "await page.goto(`/${locale}${sitePath(locale, address)}`);\n        await expect(page.locator(\"h1\").first()).toBeVisible();\n        await expect(page.locator(\"header[data-app-hide]\")"],
    ['"/login", "/signup"].map((address) => `/${locale}${address}`)', '"/login", "/signup"].map((address) => `/${locale}${sitePath(locale, address)}`)'],
  ],
  "e2e/bookings-calendars-real-app.spec.ts": [before(AR_JSON), ["page.goto(`/${locale}/hilfe#kalender`)", 'page.goto(`/${locale}${sitePath(locale, "/hilfe#kalender")}`)']],
  "e2e/bookings-site-real-app.spec.ts": [
    before(AR_JSON),
    ["read(page, `/${locale}${path}`)", "read(page, `/${locale}${sitePath(locale, path)}`)"],
    ["page.goto(`/${locale}/hilfe`)", 'page.goto(`/${locale}${sitePath(locale, "/hilfe")}`)', 2],
    ["page.goto(`/${locale}/funktionen`)", 'page.goto(`/${locale}${sitePath(locale, "/funktionen")}`)'],
  ],
  "e2e/header-alignment.spec.ts": [
    ['import { expect, test } from "@playwright/test";\n', `import { expect, test } from "@playwright/test";\n\n${E2E_IMPORT}`],
    ["page.goto(`/${locale}${path}`)", "page.goto(`/${locale}${sitePath(locale, path)}`)"],
  ],
  "e2e/a11y.spec.ts": [
    ["address: `/${cell.locale}${route}`", "address: `/${cell.locale}${sitePath(cell.locale, route)}`"],
    ['import { enterDemoCode } from "./auth";\n', `${E2E_IMPORT}\nimport { enterDemoCode } from "./auth";\n`],
  ],
  "e2e/security-headers-app.spec.ts": [
    ["sweep(page, `/${locale}${route}`)", "sweep(page, `/${locale}${sitePath(locale, route)}`)"],
    ['import { enterDemoCode } from "./auth";\n', `${E2E_IMPORT}\nimport { enterDemoCode } from "./auth";\n`],
  ],
  "e2e/production-shape.spec.ts": [before(AR_JSON), ["    path: `/${locale}${page}`,\n    words: [...PAYMENTS_WORDS, ...BOOKING_WORDS]", "    path: `/${locale}${sitePath(locale, page)}`,\n    words: [...PAYMENTS_WORDS, ...BOOKING_WORDS]"]],
};

const texts = new Map();
const read = (file) => texts.get(file) ?? readFileSync(path.join(root, file), "utf8");
let failed = false;
for (const [file, edits] of Object.entries(EDITS)) {
  let text = read(file);
  for (const [from, to, count = 1] of edits) {
    const found = text.split(from).length - 1;
    if (found !== count) {
      console.error(`${file}: expected ${String(count)} × ${JSON.stringify(from.slice(0, 100))}, found ${String(found)}`);
      failed = true;
      continue;
    }
    text = text.replaceAll(from, () => to);
  }
  texts.set(file, text);
}
const ADDRESS = new RegExp(`/(en|ar)/(${Object.keys(WORDS).join("|")})(?=["'\`#?])`, "g");
for (const file of LITERAL) {
  const text = read(file);
  const next = text.replace(ADDRESS, (_, locale, word) => `/${locale}/${WORDS[word]}`);
  if (next === read(file) && !EDITS[file]) {
    console.error(`${file}: no literal address left to change`);
    failed = true;
  }
  texts.set(file, next);
}
if (failed) process.exit(1);
if (flag === "--check") {
  console.log(`${String(texts.size)} files would change`);
  process.exit(0);
}
for (const [file, text] of texts) writeFileSync(path.join(root, file), text);
mkdirSync(path.join(root, "e2e"), { recursive: true });
copyFileSync(path.join(import.meta.dirname, "files/e2e/localized-slugs-app.spec.ts"), path.join(root, "e2e/localized-slugs-app.spec.ts"));
console.log(`${String(texts.size)} files changed, 1 new`);
