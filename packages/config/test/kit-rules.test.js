import { RuleTester } from "eslint";
import tseslint from "typescript-eslint";
import { afterAll, describe, expect, it } from "vitest";

import { createConfig } from "../eslint/index.js";
import { DIRECT_GLYPHS, HAND_BUILT_SURFACES, KIT_SEVERITY } from "../eslint/kit-exceptions.js";
import iconsFromKit from "../eslint/rules/icons-from-kit.js";
import noHandBuiltCard from "../eslint/rules/no-hand-built-card.js";

RuleTester.afterAll = afterAll;
RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const tester = new RuleTester({ languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } } });
const card = (tone, as = "") => [{ messageId: "card", data: { tone, as } }];

tester.run("no-hand-built-card", noHandBuiltCard, {
  valid: [
    `const a = <Card as="section" size="sm" className="grid gap-3 lg:p-6" />;`,
    // A control, a choice, a field's frame, a frame without a fill, a drawing, paper, a band in the brand colour, a tile.
    `const a = <a className="rounded-lg border border-line bg-surface p-4" href="/x">x</a>;`,
    `const a = <label className="rounded-lg border border-line-strong bg-surface p-4">x</label>;`,
    `const a = <div className="rounded-lg border border-line p-4" />;`,
    `const a = <div className="rounded-xl border border-line bg-ink" />;`,
    `const a = <div className="rounded-lg border border-line bg-white" />;`,
    `const a = <div className="rounded-xl bg-primary p-6" />;`,
    `const a = <div className="rounded-md border border-line bg-surface p-3" />;`,
    `const a = <div className="aspect-video rounded-lg bg-canvas-muted" />;`,
    `const a = <div className="rounded-creator-card border border-creator-line bg-creator-surface p-4" />;`,
    // Only at some widths: the frame around a phone preview from 1024 px on.
    `const a = <div className="lg:rounded-xl lg:border lg:border-line lg:bg-surface" />;`,
    // A picture's frame on the quiet fill has no padding.
    `const a = <div className="overflow-hidden rounded-lg border border-line bg-canvas-muted" />;`,
    // Names nobody in this file wrote down, and a constant with half a card.
    `import { CARD } from "./look"; const a = <div className={CARD} />;`,
    `const FRAME = "rounded-lg border border-line"; const a = <div className={cn(FRAME, "p-4")} />;`,
    `let look = "rounded-lg border border-line bg-surface"; look = "p-4"; const a = <div className={look} />;`,
    `const LOOP = LOOP + "rounded-lg"; const a = <div className={LOOP} />;`,
  ],
  invalid: [
    { code: `const a = <div className="grid gap-3 rounded-lg border border-line bg-surface p-4" />;`, errors: card("surface") },
    { code: `const a = <section className="rounded-xl border border-line bg-surface-elevated p-6" />;`, errors: card("elevated", ' as="section"') },
    { code: `const a = <li className={cn("rounded-panel border border-line bg-surface", open && "p-4")} />;`, errors: card("surface", ' as="li"') },
    { code: `const a = <form className="grid gap-3 rounded-lg border border-line bg-surface p-4" />;`, errors: card("surface", " asChild") },
    { code: "const a = <ul className={`rounded-lg border border-line-strong bg-surface ${x}`} />;", errors: card("surface", ' as="ul"') },
    { code: `const a = <article className={cn("mk-panel rounded-xl", dark ? "bg-ink" : "bg-canvas-muted", "p-6")} />;`, errors: card("muted", ' as="article"') },
    { code: `const a = <div className="rounded-xl border border-dashed border-line-strong p-8" />;`, errors: card("empty") },
    // A frame around the quiet fill is a card as well (the page draft on the sign-up page had one).
    { code: `const a = <figure className="flex rounded-xl border border-line bg-canvas-muted p-3" />;`, errors: card("muted", ' as="figure"') },
    // Ways around the class list: joined strings, a constant of the file, a template's own expressions, a class map.
    { code: `const a = <div className={"rounded-lg border border-line " + "bg-surface p-4"} />;`, errors: card("surface") },
    { code: `const CARD = "rounded-lg border border-line bg-surface p-4"; const a = <div className={CARD} />;`, errors: card("surface") },
    { code: `const FRAME = "rounded-lg border border-line" as const; const a = <div className={cn(FRAME, "bg-surface p-4")} />;`, errors: card("surface") },
    { code: "const a = <div className={`rounded-lg border ${open ? \"border-line-strong\" : \"border-line\"} bg-surface p-4`} />;", errors: card("surface") },
    { code: `const a = <div className={cn({ "rounded-lg border border-line bg-surface": true })} />;`, errors: card("surface") },
    // Elements that can be a card too; the kit's Card takes them as its child.
    ...["nav", "main", "fieldset", "span", "table", "blockquote"].map((name) => ({ code: `const a = <${name} className="rounded-lg border border-line bg-surface p-4" />;`, errors: card("surface", " asChild") })),
  ],
});

tester.run("icons-from-kit", iconsFromKit, {
  valid: [
    `import { icons, upIcon } from "@linkyo/ui";`,
    `import type { LucideIcon } from "lucide-react";`,
    `import { type LucideIcon } from "lucide-react";`,
    { code: `import { Music, Video } from "lucide-react";`, filename: "/repo/apps/web/src/features/app/kind-icons.ts" },
    { code: `export { Music, Video } from "lucide-react";`, filename: "/repo/apps/web/src/features/app/kind-icons.ts" },
    `export type { LucideIcon } from "lucide-react";`,
    `export { type LucideIcon } from "lucide-react";`,
    `export { icons } from "@linkyo/ui"; export * from "./list"; const a = await import("./screen");`,
  ],
  invalid: [
    { code: `import { Trash2 } from "lucide-react";`, errors: [{ messageId: "direct", data: { name: "Trash2" } }] },
    { code: `import { Trash2 as Bin, type LucideIcon, Plus } from "lucide-react";`, errors: 2 },
    { code: `import * as Lucide from "lucide-react";`, errors: 1 },
    { code: `import { Music } from "lucide-react";`, filename: "/repo/apps/web/src/features/app/icons.ts", errors: 1 },
    // Passed on, one glyph's own file, and fetched later.
    { code: `export { Trash2 } from "lucide-react";`, errors: [{ messageId: "direct", data: { name: "Trash2" } }] },
    { code: `export * from "lucide-react";`, errors: [{ messageId: "direct", data: { name: "the glyphs" } }] },
    { code: `import Trash2 from "lucide-react/dist/esm/icons/trash-2";`, errors: [{ messageId: "direct", data: { name: "the glyphs" } }] },
    { code: `import { DynamicIcon } from "lucide-react/dynamic";`, errors: [{ messageId: "direct", data: { name: "DynamicIcon" } }] },
    { code: `const glyphs = await import("lucide-react");`, errors: [{ messageId: "direct", data: { name: "the glyphs" } }] },
  ],
});

describe("where the kit's rules hold", () => {
  const rulesOf = (options) => createConfig({ react: true, tsconfigRootDir: import.meta.dirname, ...options }).filter((block) => block.rules?.["linkyo/no-hand-built-card"] ?? block.rules?.["linkyo/icons-from-kit"]);

  it("in the web app, not in the kit that builds them", () => {
    expect(rulesOf({ next: true })[0]?.rules).toEqual({ "linkyo/no-hand-built-card": KIT_SEVERITY, "linkyo/icons-from-kit": KIT_SEVERITY });
    expect(rulesOf({})).toEqual([]);
  });

  it("names code only: a pattern open at its end makes eslint read the stylesheets and pictures beside the code", () => {
    for (const pattern of [...HAND_BUILT_SURFACES, ...DIRECT_GLYPHS]) expect(pattern).toMatch(/\/\*\*$|\.tsx?$|\.\{ts,tsx\}$/);
  });

  it("with the listed exceptions and no others", () => {
    const off = rulesOf({ next: true }).filter((block) => Object.values(block.rules).includes("off"));
    expect(off.map((block) => block.files)).toEqual([HAND_BUILT_SURFACES, DIRECT_GLYPHS]);
  });
});
