#!/usr/bin/env node
/* eslint-disable no-console -- a command-line tool prints its result. */
/**
 * Programme D3.10, the localized slugs: every edit outside the new files, as exact replacements.
 *
 *   node slugs.codemod.mjs <apps/web folder> [--check]
 *
 * Each edit names a file, the text it expects and how often; a text that is not there exactly that often stops the run
 * before anything is written, so a file another builder changed meanwhile is never half edited.
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const [root, flag] = process.argv.slice(2);
if (!root) throw new Error("usage: slugs.codemod.mjs <apps/web folder> [--check]");
const HERE = import.meta.dirname;

const IMPORT = 'import { sitePath } from "@/i18n/pathnames";\n';
const after = (line, extra = IMPORT) => [line, `${line}${extra}`];

/** file → [[from, to, count = 1], …] */
const EDITS = {
  "src/proxy.ts": [
    ['import { routing } from "./i18n/routing";\n', 'import { SITE_PATHNAMES } from "./i18n/pathnames";\nimport { routing } from "./i18n/routing";\n'],
    ["const intl = createMiddleware(routing);", "// The website's addresses in each language (i18n/pathnames.ts): \"/en/features\" shows the page in app/[locale]/funktionen.\nconst intl = createMiddleware({ ...routing, pathnames: SITE_PATHNAMES });"],
  ],
  "next.config.ts": [
    ['import { routing } from "./src/i18n/routing";\n', 'import { localizedSlugRedirects } from "./src/i18n/pathnames";\nimport { routing } from "./src/i18n/routing";\n'],
    ["route renders (features/examples/renamed.ts); so do the old password pages.", "route renders (features/examples/renamed.ts); so do the old password pages, and a page's address with\n  // another language's word (\"/en/funktionen\" → \"/en/features\", i18n/pathnames.ts)."],
    ["[...renamedExampleRedirects(routing.locales), ...passwordRedirects]", "[...renamedExampleRedirects(routing.locales), ...passwordRedirects, ...localizedSlugRedirects()]"],
  ],
  "src/lib/seo.ts": [
    ['import { routing } from "@/i18n/routing";\n', 'import { sitePath } from "@/i18n/pathnames";\nimport { routing } from "@/i18n/routing";\n'],
    ["one. German is the default (\"x-default\").\n */", "one. German is the default (\"x-default\"). `path` is the page's name in the code (its folder); each language's\n * address is its own word (i18n/pathnames.ts).\n */"],
    ["const at = (code: string) => `/${code}${path}`;", "const at = (code: string) => `/${code}${sitePath(code, path)}`;"],
    ["new URL(`/${locale}${path}`, base).toString();", "new URL(`/${locale}${sitePath(locale, path)}`, base).toString();"],
  ],
  "src/features/help/href.ts": [
    [
      " * article and not the list of all of them (features/app/routes.ts; Home's first load, ADR 0110 §24).\n */\nexport const helpAddress = (locale: string, slug?: HelpSlug): string => `/${locale}/hilfe${slug ? `#${slug}` : \"\"}`;",
      " * article and not the list of all of them (features/app/routes.ts; Home's first load, ADR 0110 §24). The page's word in\n * each language stands here a second time, for the same reason: i18n/pathnames.ts has the table (13 B against 300 on\n * Home); search.test.ts holds the two equal.\n */\nexport const helpAddress = (locale: string, slug?: HelpSlug): string => `/${locale}/${locale === \"de\" ? \"hilfe\" : \"help\"}${slug ? `#${slug}` : \"\"}`;",
    ],
  ],
  "src/features/help/articles.ts": [["help page (`/de/hilfe#statistik`) and the name", "help page (`/de/hilfe#statistik`, `/en/help#statistik`) and the name"]],
  "src/components/locale-switch.tsx": [
    ['import { Link, usePathname } from "@/i18n/navigation";\n', 'import { Link, usePathname } from "@/i18n/navigation";\nimport { internalPath, sitePath } from "@/i18n/pathnames";\n'],
    ["const pathname = usePathname();", "// The page's name, whatever its address is in this language (\"/help\" and \"/hilfe\" are one page).\n  const pathname = internalPath(locale, usePathname());"],
    ["href={pathname}", "href={sitePath(code, pathname)}"],
  ],
  "src/features/marketing/header.tsx": [
    after('import { Link } from "@/i18n/navigation";\n'),
    ["href: `/${locale}/funktionen`", 'href: `/${locale}${sitePath(locale, "/funktionen")}`'],
    ["href: `/${locale}/hilfe`", 'href: `/${locale}${sitePath(locale, "/hilfe")}`'],
  ],
  "src/features/marketing/footer.tsx": [
    ['import { useTranslations } from "next-intl";\n', 'import { useLocale, useTranslations } from "next-intl";\n'],
    after('import { Link } from "@/i18n/navigation";\n'),
    ['  const t = useTranslations("marketing.footer");\n', '  const t = useTranslations("marketing.footer");\n  const locale = useLocale();\n'],
    ["<Link key={link.key} href={link.href} className={linkClass}>", "<Link key={link.key} href={sitePath(locale, link.href)} className={linkClass}>"],
  ],
  "src/features/marketing/sections.tsx": [
    after('import { Link } from "@/i18n/navigation";\n'),
    ['  const t = useTranslations("marketing");\n  const items = faqQuestions(', '  const t = useTranslations("marketing");\n  const locale = useLocale();\n  const items = faqQuestions('],
    ['href="/hilfe"', 'href={sitePath(locale, "/hilfe")}'],
  ],
  "src/features/marketing/pages/help-page.tsx": [
    after('import { Link } from "@/i18n/navigation";\n'),
    ["{ href: article.related, label:", "{ href: sitePath(locale, article.related), label:"],
    ['contactHref="/kontakt"', 'contactHref={sitePath(locale, "/kontakt")}'],
    ['<Link href="/kontakt"', '<Link href={sitePath(locale, "/kontakt")}'],
  ],
  "src/features/marketing/pages/about-page.tsx": [after('import { Link } from "@/i18n/navigation";\n'), ['<Link href="/kontakt"', '<Link href={sitePath(locale, "/kontakt")}']],
  "src/features/marketing/pages/security-page.tsx": [after('import { Link } from "@/i18n/navigation";\n'), ['<Link href="/kontakt"', '<Link href={sitePath(locale, "/kontakt")}']],
  "src/features/marketing/pages/contact-page.tsx": [after('import { Link } from "@/i18n/navigation";\n'), ['<Link href="/hilfe"', '<Link href={sitePath(locale, "/hilfe")}']],
  "src/features/marketing/pages/features-page.tsx": [after('import { Link } from "@/i18n/navigation";\n'), ["<Link href={group.href}", "<Link href={sitePath(locale, group.href)}"]],
  "src/features/marketing/pages/changelog-page.tsx": [after('import { Link } from "@/i18n/navigation";\n'), ["<Link href={entry.href}", "<Link href={sitePath(locale, entry.href)}"]],
};

EDITS["src/features/app/bookings/calendars-group.tsx"] = [
  ['import { useTranslations } from "next-intl";\n', 'import { useLocale, useTranslations } from "next-intl";\n'],
  after('import { ListGroup } from "../list";\n', 'import { helpLink } from "../routes";\n'),
  ['  const t = useTranslations("app.bookings.options.calendars");\n  const { help } = useBookings();\n', '  const t = useTranslations("app.bookings.options.calendars");\n  const locale = useLocale();\n  const { help } = useBookings();\n'],
  ["href={`/hilfe#${ANCHOR}`}", "href={helpLink(locale, ANCHOR)}"],
];

let failed = false;
const written = [];
for (const [file, edits] of Object.entries(EDITS)) {
  const target = path.join(root, file);
  let text = readFileSync(target, "utf8");
  for (const [from, to, count = 1] of edits) {
    const found = text.split(from).length - 1;
    if (found !== count) {
      console.error(`${file}: expected ${String(count)} × ${JSON.stringify(from.slice(0, 90))}, found ${String(found)}`);
      failed = true;
      continue;
    }
    text = text.replaceAll(from, () => to);
  }
  written.push([target, text]);
}
if (failed) process.exit(1);
if (flag === "--check") {
  console.log(`${String(written.length)} files would change`);
  process.exit(0);
}
for (const [target, text] of written) writeFileSync(target, text);
for (const file of ["src/i18n/pathnames.ts", "src/i18n/pathnames.test.ts"]) {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  copyFileSync(path.join(HERE, "files", file), path.join(root, file));
}
console.log(`${String(written.length)} files changed, 2 new`);
