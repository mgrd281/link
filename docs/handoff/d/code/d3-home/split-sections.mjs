#!/usr/bin/env node
/**
 * Step 0 of D3's home page: takes features/marketing/sections.tsx apart, one file per section, so that several builders
 * can work without editing the same file. A pure move: the markup of each section stays as it is, but for two things
 * that every section now takes from one place: the container (`Shell`, `wide` from 1280 px) and the title (`SectionTitle`).
 *
 *   node split-sections.mjs <path to apps/web/src/features/marketing>
 *
 * It writes section.tsx, trust.tsx, strip.tsx, pricing-summary.tsx, faq.tsx and final-cta.tsx, and changes the import
 * lines of home.tsx, pages/about-page.tsx and pages/features-page.tsx. sections.tsx is left where it is: remove it with
 * git afterwards. It stops without writing anything if a place it cuts at is not there exactly once.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
if (!dir) {
  console.error("usage: split-sections.mjs <features/marketing>");
  process.exit(2);
}
const source = readFileSync(join(dir, "sections.tsx"), "utf8");
const at = (marker) => {
  const first = source.indexOf(marker);
  if (first < 0 || source.indexOf(marker, first + 1) >= 0) throw new Error(`not exactly once in sections.tsx: ${marker.slice(0, 60)}`);
  return first;
};
const cut = (from, to) => source.slice(at(from), at(to)).trimEnd();

const TRUST = cut("const TRUST_ICONS = ", "const nameOf = ");
const STRIP = cut("const nameOf = ", "/** The words a plan card shows above its lines");
const PRICING = cut("/** The words a plan card shows above its lines", "/**\n * Questions as a calm list");
const FAQ = cut("/**\n * Questions as a calm list", "/**\n * The last word, in the brand color");
const FINAL = cut("/**\n * The last word, in the brand color", "export { order };");

const replaced = (text, pairs) =>
  pairs.reduce((now, [from, to]) => {
    if (now.split(from).length !== 2) throw new Error(`not exactly once: ${from.slice(0, 80)}`);
    return now.replace(from, () => to);
  }, text);

const files = {
  "section.tsx": `import { cn } from "@linkyo/ui";
import type { ReactNode } from "react";

import { SECTION_TITLE } from "./headings";

/**
 * The website's one container: \`max-w-content\` (1120 px) with the page's side padding. \`wide\` is the home page, whose
 * header and hero span \`content-wide\` (1600 px) from 1280 px (ADR 0084 §5): every section and the footer then share
 * their start line. It always fills its place (\`w-full\`): in a grid, \`mx-auto\` alone would shrink a section to its
 * words and centre it a few pixels off the line.
 */
export const container = (wide = false) => cn("mx-auto w-full max-w-content px-5 md:px-10", wide && "xl:max-w-content-wide");

/** A section of the website: its anchor, its name for screen readers and the container. */
export function Shell({ id, labelledBy, wide = false, className, children }: { id?: string | undefined; labelledBy: string; wide?: boolean; className?: string | undefined; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={labelledBy} className={cn(container(wide), "scroll-mt-24", className)}>
      {children}
    </section>
  );
}

/**
 * A section's title (h2), the one way the website sets it: the title, a second line in Linkyo Teal where the title has
 * two halves (\`accent\`), and one sentence. Centred from \`md\` over a centred section, at the start edge otherwise.
 */
export function SectionTitle({
  id,
  title,
  accent,
  lead,
  center = false,
  above,
}: {
  id: string;
  title: ReactNode;
  accent?: ReactNode;
  lead?: ReactNode;
  center?: boolean;
  /** A small label over the title (the playground's "Ohne Anmeldung"). */
  above?: ReactNode;
}) {
  return (
    <header className={cn("mk-reveal grid max-w-prose gap-4", center && "md:mx-auto md:justify-items-center md:text-center")}>
      {above}
      <h2 id={id} className={SECTION_TITLE}>
        {accent === undefined ? (
          title
        ) : (
          <>
            <span className="block">{title}</span>
            <span className="block text-link">{accent}</span>
          </>
        )}
      </h2>
      {lead ? <p className="text-body-lg text-pretty text-fg-secondary">{lead}</p> : null}
    </header>
  );
}
`,
  "trust.tsx": `import { Icon } from "@linkyo/ui";
import { Check, Gift, Server, ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";

import { order } from "./hero";
import { freeTrustBody, type SiteState } from "./pricing";
import { Shell } from "./section";

${replaced(TRUST, [['<Shell labelledBy="trust-title" className="w-full pb-12 md:pb-24">', '<Shell wide labelledBy="trust-title" className="pb-12 md:pb-24">']])}
`,
  "strip.tsx": `import { Button, cn, Icon, icons } from "@linkyo/ui";
import { useTranslations } from "next-intl";

import { EXAMPLES } from "@/features/examples/catalog";
import { LOOKS, PEOPLE_LOOKS } from "@/features/examples/looks";
import { Link } from "@/i18n/navigation";

import { phoneSizes } from "./assets";
import { DriftScroller } from "./drift-scroller";
import { EXAMPLE_SHOTS, STRIP, type ExampleShot } from "./examples";
import { Picture } from "./picture";
import { source } from "./picture-source";
import { container, SectionTitle } from "./section";

${replaced(STRIP, [
  ['<div className="mx-auto max-w-content px-5 md:px-10">', "<div className={container(true)}>"],
  ["<SectionHeader ", "<SectionTitle "],
])}
`.replace("import { Button, cn, Icon, icons }", "import { Button, Icon, icons }"),
  "pricing-summary.tsx": `import { Badge, Button, cn, Icon, icons } from "@linkyo/ui";
import { Check } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { VAT_MODE } from "@/features/payments/prices";
import { Link } from "@/i18n/navigation";

import { bdi } from "./pages/text";
import { billingQuestions, pricingPlans, pricingValues, type Plan, type PlanLine, type SiteState } from "./pricing";
import { SectionTitle, Shell } from "./section";

${replaced(PRICING, [
  ['<Shell id="pricing" labelledBy="pricing-title" className="grid w-full grid-cols-1', '<Shell wide id="pricing" labelledBy="pricing-title" className="grid grid-cols-1'],
  ["<SectionHeader ", "<SectionTitle "],
])}
`,
  "faq.tsx": `import { Icon, icons } from "@linkyo/ui";
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";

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
  [" * in its corner, the promise, and the address field.\n */", " * in its corner, the promise, and the address field. `wide` on the home page (its container); the site pages keep theirs.\n */"],
  ["export function FinalCta() {", "export function FinalCta({ wide = false }: { wide?: boolean }) {"],
  ['className="mx-auto w-full max-w-content scroll-mt-24 px-5 md:px-10"', 'className={cn(container(wide), "scroll-mt-24")}'],
])}
`,
};

const home = readFileSync(join(dir, "home.tsx"), "utf8");
const pages = ["pages/about-page.tsx", "pages/features-page.tsx"].map((name) => [name, readFileSync(join(dir, name), "utf8")]);
const changed = {
  "home.tsx": replaced(home, [
    ['import { Faq, FinalCta, Pricing, Templates, Trust } from "./sections";', 'import { Faq } from "./faq";\nimport { FinalCta } from "./final-cta";\nimport { Pricing } from "./pricing-summary";\nimport { Templates } from "./strip";\nimport { Trust } from "./trust";'],
    ["<FinalCta />", "<FinalCta wide />"],
  ]),
  ...Object.fromEntries(pages.map(([name, text]) => [name, replaced(text, [['import { FinalCta } from "../sections";', 'import { FinalCta } from "../final-cta";']])])),
};
for (const [name, text] of Object.entries({ ...files, ...changed })) writeFileSync(join(dir, name), text);
console.log(`written: ${[...Object.keys(files), ...Object.keys(changed)].join(", ")}; now remove sections.tsx with git`);
