#!/usr/bin/env node
/* eslint-disable no-console -- a command-line tool prints its result. */
/**
 * D3, package G: takes features/marketing/sections.tsx apart, one file per section, so that several builders can work
 * without editing the same file. A pure move, but for one thing: every section takes its container from ./section.tsx,
 * `wide` on the home page, so all of them start on the hero's line.
 *
 *   node split-sections.mjs <apps/web/src/features/marketing>
 *
 * Runs after D2 (SectionHeader in ./section-header.tsx, glyphs from @linkyo/ui) and after the slugs (sitePath in the
 * questions). It writes nothing if a place it cuts at is not there exactly once. sections.tsx itself stays: `git rm` it.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
if (!dir) {
  console.error("usage: split-sections.mjs <features/marketing>");
  process.exit(2);
}
const read = (name) => readFileSync(join(dir, name), "utf8");
const source = read("sections.tsx");
const at = (marker) => {
  const first = source.indexOf(marker);
  if (first < 0 || source.indexOf(marker, first + 1) >= 0) throw new Error(`not exactly once in sections.tsx: ${marker.slice(0, 60)}`);
  return first;
};
const cut = (from, to) => source.slice(at(from), at(to)).trimEnd();
const replaced = (text, pairs) =>
  pairs.reduce((now, [from, to]) => {
    if (now.split(from).length !== 2) throw new Error(`not exactly once: ${from.slice(0, 90)}`);
    return now.replace(from, () => to);
  }, text);

const TRUST = cut("const TRUST_ICONS = ", "const nameOf = ");
const STRIP = cut("const nameOf = ", "/** The words a plan card shows above its lines");
const PRICING = cut("/** The words a plan card shows above its lines", "/**\n * Questions as a calm list");
const FAQ = cut("/**\n * Questions as a calm list", "/**\n * The last word, in the brand color");
const FINAL = cut("/**\n * The last word, in the brand color", "export { order };");

const files = {
  "section.tsx": `import { cn } from "@linkyo/ui";
import type { ReactNode } from "react";

/**
 * The website's one container: \`max-w-content\` (1120 px) with the page's side padding. \`wide\` is the home page, whose
 * header and hero span \`content-wide\` (1600 px) from 1280 px (ADR 0084 §5): every section and the footer then share
 * their start line. It always fills its place (\`w-full\`): in a grid, \`mx-auto\` alone shrinks a section to its words
 * and centres it a few pixels off the line.
 */
export const container = (wide = false) => cn("mx-auto w-full max-w-content px-5 md:px-10", wide && "xl:max-w-content-wide");

/** A section of the website: its anchor, its name for screen readers and the container. */
export function Shell({ id, labelledBy, wide = false, className, children }: { id?: string; labelledBy: string; wide?: boolean; className?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={labelledBy} className={cn(container(wide), "scroll-mt-24", className)}>
      {children}
    </section>
  );
}
`,
  "trust.tsx": `import { hostingIcon, Icon, icons } from "@linkyo/ui";
import { useTranslations } from "next-intl";

import { order } from "./hero";
import { freeTrustBody, type SiteState } from "./pricing";
import { Shell } from "./section";

${replaced(TRUST, [['<Shell labelledBy="trust-title" className="w-full pb-12 md:pb-24">', '<Shell wide labelledBy="trust-title" className="pb-12 md:pb-24">']])}
`,
  "strip.tsx": `import { Button, Icon, icons } from "@linkyo/ui";
import { useTranslations } from "next-intl";

import { EXAMPLES } from "@/features/examples/catalog";
import { LOOKS, PEOPLE_LOOKS } from "@/features/examples/looks";
import { Link } from "@/i18n/navigation";

import { phoneSizes } from "./assets";
import { DriftScroller } from "./drift-scroller";
import { EXAMPLE_SHOTS, STRIP, type ExampleShot } from "./examples";
import { Picture } from "./picture";
import { source } from "./picture-source";
import { container } from "./section";
import { SectionHeader } from "./section-header";

${replaced(STRIP, [['<div className="mx-auto max-w-content px-5 md:px-10">', "<div className={container(true)}>"]])}
`,
  "pricing-summary.tsx": `import { Badge, Button, Card, cn, Icon, icons } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { VAT_MODE } from "@/features/payments/prices";
import { Link } from "@/i18n/navigation";

import { bdi } from "./pages/text";
import { billingQuestions, pricingPlans, pricingValues, type Plan, type PlanLine, type SiteState } from "./pricing";
import { Shell } from "./section";
import { SectionHeader } from "./section-header";

${replaced(PRICING, [['<Shell id="pricing" labelledBy="pricing-title" className="grid w-full grid-cols-1', '<Shell wide id="pricing" labelledBy="pricing-title" className="grid grid-cols-1']])}
`,
  "faq.tsx": `import { Icon, icons } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { sitePath } from "@/i18n/pathnames";

import { SECTION_TITLE } from "./headings";
import { bdi } from "./pages/text";
import { faqQuestions, type SiteState } from "./pricing";
import { Shell } from "./section";

${replaced(FAQ, [['<Shell id="faq" ', '<Shell wide id="faq" ']])}
`,
  "final-cta.tsx": `import { cn, LogoGlyph } from "@linkyo/ui";
import { useTranslations } from "next-intl";

import { ClaimForm } from "./claim-form";
import { container } from "./section";

${replaced(FINAL, [
  [" * in its corner, the promise, and the address field.\n */", " * in its corner, the promise, and the address field. `wide` on the home page; the site pages keep their column.\n */"],
  ["export function FinalCta() {", "export function FinalCta({ wide = false }: { wide?: boolean }) {"],
  ['className="mx-auto w-full max-w-content scroll-mt-24 px-5 md:px-10"', 'className={cn(container(wide), "scroll-mt-24")}'],
])}
`,
};

const changed = {
  "home.tsx": [
    ['import { Faq, FinalCta, Pricing, Templates, Trust } from "./sections";\n', 'import { Pricing } from "./pricing-summary";\nimport { Templates } from "./strip";\nimport { Trust } from "./trust";\n'],
    ['import { MarketingFooter } from "./footer";\n', 'import { Faq } from "./faq";\nimport { FinalCta } from "./final-cta";\nimport { MarketingFooter } from "./footer";\n'],
    ["<FinalCta />", "<FinalCta wide />"],
  ],
  "pages/about-page.tsx": [['import { FinalCta } from "../sections";', 'import { FinalCta } from "../final-cta";']],
  "pages/features-page.tsx": [['import { FinalCta } from "../sections";', 'import { FinalCta } from "../final-cta";']],
};
const texts = { ...files, ...Object.fromEntries(Object.entries(changed).map(([name, pairs]) => [name, replaced(read(name), pairs)])) };
for (const [name, text] of Object.entries(texts)) writeFileSync(join(dir, name), text);
console.log(`written: ${Object.keys(texts).join(", ")}; now: git rm sections.tsx`);
