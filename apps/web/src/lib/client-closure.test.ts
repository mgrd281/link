import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { firstLoad, LINKYO, pagesIn, type Tree } from "./client-closure";

const root = mkdtempSync(path.join(tmpdir(), "client-closure-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const tree: Tree = { src: path.join(root, "src"), packages: path.join(root, "packages") };
const seed = (file: string, text: string) => {
  const target = path.join(root, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, text);
};
const chain = (page: string, reached: string, stopAt: string[] = []) => firstLoad(page, { tree, stopAt }).get(reached)?.join(" → ");
const reached = (page: string, stopAt: string[] = []) => [...firstLoad(page, { tree, stopAt }).keys()].sort();

const blocks = (sideEffects: boolean) => JSON.stringify({ name: "@linkyo/blocks", ...(sideEffects ? {} : { sideEffects: false }), exports: { ".": "./src/index.ts", "./rules": "./src/rules.ts" } });
seed("packages/blocks/package.json", blocks(false));
seed("packages/blocks/src/index.ts", 'export * from "./rules";\nexport * from "./schema";\nexport { deep as renamed } from "./deep";\n');
seed("packages/blocks/src/rules.ts", "export const LIMIT = 3;\nexport function rule() {}\n");
seed("packages/blocks/src/deep.ts", 'import { LIMIT } from "./rules";\nexport const deep = LIMIT;\n');
seed("packages/blocks/src/schema.ts", 'import * as z from "zod";\nimport { LIMIT } from "./rules";\nexport const schema = z.string().max(LIMIT);\nexport type Page = string;\n');
// The same package without the line that says its modules do nothing on their own.
seed("packages/heavy/package.json", JSON.stringify({ name: "@linkyo/heavy", exports: { ".": "./src/index.ts" } }));
seed("packages/heavy/src/index.ts", 'export * from "./light";\nexport * from "./schema";\n');
seed("packages/heavy/src/light.ts", "export const light = 1;\n");
seed("packages/heavy/src/schema.ts", 'import * as z from "zod";\nexport const schema = z.string();\n');

seed("src/app/layout.tsx", 'import { Shell } from "@/features/shell";\nexport default Shell;\n');
seed("src/features/shell.tsx", '"use client";\nimport "./shell.css";\nexport const Shell = () => null;\n');
seed("src/features/shell.css", ".shell {}\n");
seed("src/app/shop/error.tsx", '"use client";\nimport { sorry } from "@/features/sorry";\nexport default sorry;\n');
seed("src/features/sorry.ts", "export const sorry = () => null;\n");
seed(
  "src/app/shop/page.tsx",
  'import { z } from "zod";\nimport { Section } from "@/features/section";\nimport type { Never } from "@/features/never";\nconst Later = () => import("@/features/later");\nexport default Section;\n',
);
// A file of the server: what it needs itself never reaches the browser, the client files it draws do.
seed("src/features/section.tsx", 'import { readFileSync } from "node:fs";\nimport { schema } from "@linkyo/blocks";\nimport { Island } from "./island";\nexport const Section = () => null;\n');
seed(
  "src/features/island.tsx",
  '"use client";\nimport { LIMIT, renamed, type Page } from "@linkyo/blocks";\nimport { useState } from "react";\nimport { act } from "./actions";\nexport * from "./helper";\nexport type { Never } from "./never";\nconst Sheet = () => import("./later");\nexport const Island = () => null;\n',
);
seed("src/features/actions.ts", '"use server";\nimport { sorry } from "./on-the-server";\nexport async function act() {}\n');
seed("src/features/on-the-server.ts", "export const sorry = 1;\n");
seed("src/features/helper.ts", 'import { check } from "./check";\nexport const helper = check;\n');
seed("src/features/check.ts", "export const check = 1;\n");
seed("src/features/never.ts", 'import "./later";\nexport type Never = string;\n');
seed("src/features/later.tsx", '"use client";\nimport { z } from "zod";\nexport default z;\n');
seed("src/app/plain/page.tsx", "export default () => null;\n");
seed("src/app/schema/page.tsx", 'import { Form } from "@/features/form";\nexport default Form;\n');
seed("src/features/form.tsx", '"use client";\nimport { schema } from "@linkyo/blocks";\nexport const Form = schema;\n');
seed("src/app/whole/page.tsx", 'import { Whole } from "@/features/whole";\nexport default Whole;\n');
seed("src/features/whole.tsx", '"use client";\nimport * as blocks from "@linkyo/blocks";\nexport const Whole = blocks;\n');
seed("src/app/heavy/page.tsx", 'import { Heavy } from "@/features/heavy";\nexport default Heavy;\n');
seed("src/features/heavy.tsx", '"use client";\nimport { light } from "@linkyo/heavy";\nexport const Heavy = light;\n');
seed("src/app/lost/page.tsx", 'import { Lost } from "@/features/lost";\nexport default Lost;\n');

describe("what a page's first load reaches, on a made-up tree", () => {
  it("starts at the page and the files around it, and walks on from the first client files", () => {
    expect(reached("app/shop/page.tsx")).toEqual([
      "app/shop/error.tsx",
      "features/actions.ts",
      "features/check.ts",
      "features/helper.ts",
      "features/island.tsx",
      "features/shell.tsx",
      "features/sorry.ts",
      "packages/blocks/src/deep.ts",
      "packages/blocks/src/rules.ts",
      "react",
    ]);
  });

  it("names the way from the page to each file", () => {
    expect(chain("app/shop/page.tsx", "features/check.ts")).toBe("app/shop/page.tsx → features/section.tsx → features/island.tsx → features/helper.ts → features/check.ts");
    expect(chain("app/shop/page.tsx", "features/sorry.ts")).toBe("app/shop/error.tsx → features/sorry.ts");
  });

  it("a page without a client file of its own still has its layout's", () => {
    expect(reached("app/plain/page.tsx")).toEqual(["features/shell.tsx"]);
  });

  it("a name from a package counts for the file that declares it, where the package allows that", () => {
    expect(chain("app/schema/page.tsx", "zod")).toBe("app/schema/page.tsx → features/form.tsx → packages/blocks/src/schema.ts → zod");
    // The whole package under one name brings all of it.
    expect(chain("app/whole/page.tsx", "zod")).toBe("app/whole/page.tsx → features/whole.tsx → packages/blocks/src/index.ts → packages/blocks/src/schema.ts → zod");
    // Without `"sideEffects": false` one name does too.
    expect(chain("app/heavy/page.tsx", "zod")).toBe("app/heavy/page.tsx → features/heavy.tsx → packages/heavy/src/index.ts → packages/heavy/src/schema.ts → zod");
  });

  it("does not enter the files it is told to stop at", () => {
    expect(reached("app/shop/page.tsx", ["features/helper.ts"])).not.toContain("features/check.ts");
    expect(reached("app/shop/page.tsx", ["features/helper.ts"])).toContain("features/helper.ts");
    expect(() => reached("app/shop/page.tsx", ["features/gone.ts"])).toThrow(/features\/gone\.ts/);
  });

  it("says so when an import leads nowhere", () => {
    expect(() => reached("app/lost/page.tsx")).toThrow('app/lost/page.tsx: cannot resolve "@/features/lost"');
  });

  it("lists the pages of a folder", () => {
    expect(pagesIn("app", tree)).toEqual(["app/heavy/page.tsx", "app/lost/page.tsx", "app/plain/page.tsx", "app/schema/page.tsx", "app/shop/page.tsx", "app/whole/page.tsx"]);
  });
});

describe("the same on Linkyo's own pages", () => {
  it("every page can be read to its end, and each has files of the browser", { timeout: 60_000 }, () => {
    const pages = pagesIn("app");
    expect(pages.length).toBeGreaterThan(75);
    for (const page of pages) expect(firstLoad(page).size, page).toBeGreaterThan(0);
  });

  it("the dashboard's home reaches the package's rules, and not the schemas beside them", () => {
    const files = firstLoad("app/[locale]/app/(shell)/page.tsx");
    expect(files.has("packages/blocks/src/rules.ts")).toBe(true);
    expect(files.has("packages/blocks/src/schema.ts")).toBe(false);
    expect(files.has("zod")).toBe(false);
  });

  it("a name counts for one file only because the package says that its modules do nothing on their own", () => {
    const manifest = JSON.parse(readFileSync(path.join(LINKYO.packages, "blocks/package.json"), "utf8")) as { sideEffects?: unknown };
    expect(manifest.sideEffects).toBe(false);
  });
});
