// D2.5 and D2.7 on a checkout: node apply.mjs <repository root> [theme|design|docs ...]
// Every edit names its old text and must meet it exactly once; a script that finds something else stops and says what.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const [root, ...asked] = process.argv.slice(2);
if (!root) throw new Error("node apply.mjs <repository root> [theme|design|docs ...]");
const groups = new Set(asked.length ? asked : ["theme", "design", "docs"]);
const here = import.meta.dirname;
const web = (path) => join(root, "apps/web", path);

function edit(path, pairs) {
  const file = join(root, path);
  let text = readFileSync(file, "utf8");
  for (const [from, to] of pairs) {
    const count = text.split(from).length - 1;
    if (count !== 1) throw new Error(`${path}: found ${count} times, expected once:\n${from.slice(0, 200)}`);
    text = text.replace(from, () => to);
  }
  writeFileSync(file, text);
  console.log("edited", path);
}
function put(name, to) {
  mkdirSync(dirname(web(to)), { recursive: true });
  copyFileSync(join(here, name), web(to));
  console.log("wrote ", `apps/web/${to}`);
}

if (groups.has("theme")) {
  put("theme-script.ts", "src/lib/theme-script.ts");
  put("theme-script.test.ts", "src/lib/theme-script.test.ts");
  put("theme-switch.tsx", "src/components/theme-switch.tsx");
  put("use-browser-color.ts", "src/features/app/use-browser-color.ts");
  put("theme-app.spec.ts", "e2e/theme-app.spec.ts");
  edit("apps/web/src/features/app/settings-screen.tsx", [["                withSystem\n", "                words\n"]]);
  const effect = (comment) => `  // ${comment}
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]') ?? document.head.appendChild(Object.assign(document.createElement("meta"), { name: "theme-color" }));
    const previous = meta.content;
    meta.content = theme.palette.bg;
    document.documentElement.style.backgroundColor = theme.palette.bg;
    return () => {
      meta.content = previous;
      document.documentElement.style.backgroundColor = "";
    };
  }, [theme.palette.bg]);
`;
  edit("apps/web/src/features/app/own-page-screen.tsx", [
    [effect("Match the browser's top bar and overscroll area to the page background."), `  // The browser's bars and the overscroll take the page's background.\n  useBrowserColor(theme.palette.bg);\n`],
    [`import { useSite } from "./site-context";\n`, `import { useSite } from "./site-context";\nimport { useBrowserColor } from "./use-browser-color";\n`],
  ]);
  edit("apps/web/src/features/app/media-kit/owner-kit-screen.tsx", [
    [effect("The browser's bars and the overscroll take the kit's background, as on the page's own view."), `  // The browser's bars and the overscroll take the kit's background, as on the page's own view.\n  useBrowserColor(theme.palette.bg);\n`],
    [`import { useEffect, useMemo, useState } from "react";`, `import { useMemo, useState } from "react";`],
    [`import { useSite } from "../site-context";\n`, `import { useSite } from "../site-context";\nimport { useBrowserColor } from "../use-browser-color";\n`],
  ]);
}

if (groups.has("design")) {
  const { words } = await import("./design-words.mjs");
  for (const locale of ["de", "en", "ar"]) {
    const file = web(`src/messages/${locale}.json`);
    const all = JSON.parse(readFileSync(file, "utf8"));
    delete all.common.phase;
    const design = all.design;
    // The old key named a colour that left with ADR 0032; same words, same place.
    design.color = Object.fromEntries(Object.entries(design.color).map(([key, value]) => [key === "violetHint" ? "tealHint" : key, value]));
    for (const [path, value] of Object.entries(words[locale])) {
      const [section, key] = path.split(".");
      design[section][key] = value;
    }
    writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`);
    console.log("edited", `apps/web/src/messages/${locale}.json`);
  }
  edit("apps/web/src/components/site-header.tsx", [
    [`        <span className="hidden rounded-full border border-line-strong px-2 text-caption text-fg-secondary sm:inline-flex">
          {t("phase")}
        </span>
`, ""],
  ]);
  edit("apps/web/src/app/[locale]/design/page.tsx", [
    [`import { tokens } from "@linkyo/tokens";\n`, `import { tokens } from "@linkyo/tokens";\nimport { auditPalette, generatePalette } from "@linkyo/tokens/creator";\n`],
    [`    { value: (4000 * 19).toLocaleString(locale), label: t("stats.pairs") },`, `    // What every creator palette is held to (packages/tokens/src/creator/palette.ts), counted, not written down.
    { value: auditPalette(generatePalette({ accent: tokens.semantic.primary.light, mode: "light" })).length.toLocaleString(locale), label: t("stats.pairs") },`],
  ]);
  edit("apps/web/src/features/design-system/foundations.tsx", [
    [`hint={t("violetHint")}`, `hint={t("tealHint")}`],
    [`const TYPE_STEPS = ["display-xl", "display", "h1", "h2", "h3", "body-lg", "body", "small", "caption"] as const;
const typeClass: Record<(typeof TYPE_STEPS)[number], string> = {
  "display-xl": "text-display-xl",
  display: "text-display",
  h1: "text-h1",
  h2: "text-h2",
  h3: "text-h3",
  "body-lg": "text-body-lg",
  body: "text-body",
  small: "text-small",
  caption: "text-caption",
};
`, `/** Every type role of tokens.text, largest first (the satisfies clause fails when a role is missing or gone). */
const TYPE_ROLES = {
  displayHero: "text-display-hero",
  display2xl: "text-display-2xl",
  displayXl: "text-display-xl",
  display: "text-display",
  displaySm: "text-display-sm",
  h1: "text-h1",
  h2: "text-h2",
  titleLg: "text-title-lg",
  h3: "text-h3",
  title: "text-title",
  bodyLg: "text-body-lg",
  body: "text-body",
  prose: "text-prose",
  label: "text-label",
  small: "text-small",
  eyebrow: "text-eyebrow",
  caption: "text-caption",
} as const satisfies Record<keyof typeof tokens.text, string>;
/** The two poster sizes show two letters: a sentence at 104 px would fill the screen. */
const LETTERS_ONLY = new Set<string>(["displayHero", "display2xl"]);
`],
    [`      <SubSection title={t("scale")}>
        <div className="grid divide-y divide-line rounded-lg border border-line bg-surface">
          {TYPE_STEPS.map((step) => {
            const style = tokens.text[step.replace(/-(\\w)/g, (_, c: string) => c.toUpperCase()) as keyof typeof tokens.text];
            return (
              <div key={step} className="grid gap-2 p-5 md:grid-cols-4 md:items-baseline md:gap-6">
                <p className="font-mono text-caption text-fg-tertiary">
                  {step} · {style.fontSize}/{style.lineHeight} · {style.fontWeight}
                </p>
                <p className={\`\${typeClass[step]} min-w-0 break-words md:col-span-3\`}>{oneLiner}</p>
              </div>
            );
          })}
        </div>
`, `      <SubSection title={t("scale")} note={t("scaleNote")}>
        <div className="grid divide-y divide-line rounded-lg border border-line bg-surface">
          {(Object.keys(TYPE_ROLES) as (keyof typeof TYPE_ROLES)[]).map((role) => {
            const style = tokens.text[role];
            const className = TYPE_ROLES[role];
            return (
              <div key={role} className="grid gap-2 p-5 md:grid-cols-4 md:items-baseline md:gap-6">
                <p dir="ltr" className="font-mono text-caption text-fg-tertiary rtl:text-end">
                  {className.replace("text-", "")} · {"fluid" in style ? \`\${String(style.fluid.min)}–\${String(style.fontSize)}\` : style.fontSize}/{style.lineHeight} · {style.fontWeight}
                </p>
                <p className={\`\${className} min-w-0 break-words md:col-span-3\`}>{LETTERS_ONLY.has(role) ? "Aa" : oneLiner}</p>
              </div>
            );
          })}
        </div>
`],
    [`      <SubSection title={t("radius")}>\n`, `      <SubSection title={t("radius")} note={t("radiusNote")}>\n`],
  ]);
  edit("apps/web/src/features/design-system/motion-icons.tsx", [
    [`  { key: "slow", className: "duration-slow" },\n`, `  { key: "slow", className: "duration-slow" },\n  { key: "page", className: "duration-page" },\n  { key: "exit", className: "duration-exit" },\n`],
    [`<ul className="grid gap-3 text-body text-fg-secondary md:grid-cols-3">
          <li className="rounded-lg border border-line bg-surface p-5">{t("principle1")}</li>
          <li className="rounded-lg border border-line bg-surface p-5">{t("principle2")}</li>
          <li className="rounded-lg border border-line bg-surface p-5">{t("principle3")}</li>
`, `<ul className="grid gap-3 text-body text-fg-secondary md:grid-cols-2">
          <li className="rounded-lg border border-line bg-surface p-5">{t("principle1")}</li>
          <li className="rounded-lg border border-line bg-surface p-5">{t("principle2")}</li>
          <li className="rounded-lg border border-line bg-surface p-5">{t("principle3")}</li>
          <li className="rounded-lg border border-line bg-surface p-5">{t("principle4")}</li>
`],
  ]);
  edit("packages/tokens/tokens.json", [[`"$description": "Sheets and pages."`, `"$description": "Larger moves and entrances (a toast, a sheet on a wide screen). A sheet on a phone springs (motion.spring); a page takes duration.page."`]]);
}

if (groups.has("docs")) {
  const adr = readFileSync(join(here, "adr-0127-section.md"), "utf8");
  const file = join(root, "docs/DECISIONS/0127-design-system-v3.md");
  const text = readFileSync(file, "utf8");
  if (text.includes("## D2.3–D2.7")) throw new Error("0127 already has the section");
  writeFileSync(file, `${text.trimEnd()}\n\n${adr.trimEnd()}\n`);
  edit("docs/DECISIONS/0127-design-system-v3.md", [
    ["[the programme](../PROGRAMME.md); the D2.2 sections record the kit's first half and its second half (the pickers and the creator tone gallery). D2.1.7", "[the programme](../PROGRAMME.md); the D2.2 sections record the kit's first half and its second half (the pickers and the creator tone gallery), and\n[D2.3–D2.7](#d23d27--adoption) how every existing screen moved onto them. It replaces parts of [0076](0076-design-system-v2.md) (listed there). D2.1.7"],
  ]);
  edit("docs/DECISIONS/0076-design-system-v2.md", [
    ["reverse: every face is one token and one `localFont` call; the founder may override it.\n", `reverse: every face is one token and one \`localFont\` call; the founder may override it.
**Replaced in part by [0127](0127-design-system-v3.md):** §3's separate Plex declarations and its two weights per family
on product pages (Plex is declared once, 400 to 700, and comes first in the stack on Arabic pages); §4's alias ban as a
warning (it is an error, and screens take their glyphs from the kit by meaning, never from \`lucide-react\` by name);
§5's \`MEDIA_TRANSPORT\` set (the rule behind it holds); §6's list of kit parts (the kit of 0127 D2.2 stands on it). Everything else here still holds: the companion per pairing, the Arabic-only \`unicode-range\`,
one glyph per meaning, the strokes and the mirroring, and the button shapes.
`],
  ]);
  edit("docs/DECISIONS/README.md", [
    ["the dark primary waits for the owner (ADR 0032, 0007); D2.2's kit section filled by the kit build | Accepted (D2.1) |", "D2.2's kit; its adoption by every screen (D2.3–D2.7: kit cards and fields, one icon per meaning, taken from the kit, `theme-color` that follows the choice and Automatic on the website, no page fade on the website and no `ViewTransition` in the dashboard, with the measurements); the dark primary waits for the owner (ADR 0032, 0007) | Accepted |"],
  ]);
  edit(".claude/skills/linkyo-design-tokens/SKILL.md", [
    ["- **Motion:** `duration-micro|standard|slow` and `ease-standard`.", "- **Motion:** `duration-micro|standard|slow` (and `duration-page`, `duration-exit`, below) and `ease-standard`."],
    ["  something leaving; only where ADR 0061 and the motion rules allow motion at all.\n", `  something leaving; only where ADR 0061 and the motion rules allow motion at all.
- **Page changes (ADR 0127, D2.6):** only creator documents fade into each other (\`app/creator-motion.css\`, imported by
  their routes). The website does not (\`@view-transition\` there cost 60 to 200 ms of LCP on a slow phone, took the taps
  while it ran and doubled the heroes' own entrance), and the dashboard uses no \`ViewTransition\`: its overlay took 3 of 6 quick
  taps on "move down" when it was tried. Lists glide with \`useFlip\`, pushes use \`motion-safe:animate-page-in\`. Do not add either
  without new measurements and, in the dashboard, the owner's answer to ADR 0061.
- **Light, dark, Automatic (ADR 0127, D2.5):** \`ThemeSwitch\` always offers the three (\`words\` shows them beside the
  icons). Nothing stored means Automatic. \`lib/theme-script.ts\` keeps \`<html data-theme>\` and the browser's bars in
  step: it flips the \`media\` of the \`theme-color\` pair, never the \`content\`. A page that sets its own colour gives a
  \`theme-color\` without a \`prefers-color-scheme\` query (creator pages) and is left alone; a client screen that shows
  another ground uses \`useBrowserColor\` (\`features/app/use-browser-color.ts\`), never a write into the first meta.
`],
    ["  The rule warns until the Stage 2 codemod, then errors.", "  The rule is an error."],
  ]);
}
