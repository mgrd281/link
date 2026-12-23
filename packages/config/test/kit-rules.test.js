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
  ],
  invalid: [
    { code: `const a = <div className="grid gap-3 rounded-lg border border-line bg-surface p-4" />;`, errors: card("surface") },
    { code: `const a = <section className="rounded-xl border border-line bg-surface-elevated p-6" />;`, errors: card("elevated", ' as="section"') },
    { code: `const a = <li className={cn("rounded-panel border border-line bg-surface", open && "p-4")} />;`, errors: card("surface", ' as="li"') },
    { code: `const a = <form className="grid gap-3 rounded-lg border border-line bg-surface p-4" />;`, errors: card("surface", " asChild") },
    { code: "const a = <ul className={`rounded-lg border border-line-strong bg-surface ${x}`} />;", errors: card("surface", ' as="ul"') },
    { code: `const a = <article className={cn("mk-panel rounded-xl", dark ? "bg-ink" : "bg-canvas-muted", "p-6")} />;`, errors: card("muted", ' as="article"') },
    { code: `const a = <div className="rounded-xl border border-dashed border-line-strong p-8" />;`, errors: card("empty") },
  ],
});

tester.run("icons-from-kit", iconsFromKit, {
  valid: [
    `import { icons, upIcon } from "@linkyo/ui";`,
    `import type { LucideIcon } from "lucide-react";`,
    `import { type LucideIcon } from "lucide-react";`,
    { code: `import { Music, Video } from "lucide-react";`, filename: "/repo/apps/web/src/features/app/kind-icons.ts" },
  ],
  invalid: [
    { code: `import { Trash2 } from "lucide-react";`, errors: [{ messageId: "direct", data: { name: "Trash2" } }] },
    { code: `import { Trash2 as Bin, type LucideIcon, Plus } from "lucide-react";`, errors: 2 },
    { code: `import * as Lucide from "lucide-react";`, errors: 1 },
    { code: `import { Music } from "lucide-react";`, filename: "/repo/apps/web/src/features/app/icons.ts", errors: 1 },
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
