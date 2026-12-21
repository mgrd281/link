import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import ts from "typescript";
import { afterAll, describe, expect, it } from "vitest";

/**
 * The third import-graph guard of creator pages (programme phase G.5), beside renderer-imports.test.ts (Laufbahn stays
 * on Laufbahn's pages) and release-imports.test.ts (no release helper in the browser). Those two follow static imports
 * only; this one also follows dynamic `import()` (and so `next/dynamic`), because a chunk loaded later is still code the
 * visitor's browser fetches.
 *
 * From the creator renderers (the four directions and direction-renderer.tsx) it walks every module reached by static
 * and dynamic imports, and from each "use client" module among them that module's own closure, static and dynamic,
 * whatever the modules inside it are marked (a module a client module imports is client code). The workspace's own
 * packages (`@linkyo/*`) are followed into their source through their `exports`. It fails on:
 *
 * - `zod` (or a `zod/…` subpath) in a client closure: the schemas are server work (ADR 0008's page budget);
 * - a value import from the root of `@linkyo/blocks` in a client closure: the root re-exports the schemas and every
 *   rule; client code names a subpath (`@linkyo/blocks/rules`, `/events`, …) instead;
 * - a date library in a client closure (Moment, Day.js, Luxon, date-fns and its time-zone add-ons, a Temporal
 *   polyfill): times are `Intl` and lib/time's work (ADR 0110 §24).
 *
 * The visitor's booking pages (the flow, the examples' flows, the manage page) are walked the same way, from their
 * pages: their islands, the month grid and sheet they load on a tap and the zone names, dynamic imports included.
 *
 * `import type` and `export type` are not followed (under `verbatimModuleSyntax` an import whose names are all marked
 * `type` inside the braces still loads its module, so it is followed).
 *
 * KNOWN was Laufbahn's client code (its `laufbahn-*` and `signposted-*` modules), which reached both until phase L
 * (Laufbahn server components) emptied the list: the page is drawn on the server and only its islands
 * (signposted-bar.tsx → laufbahn-index.tsx) run in the browser. The list stays, empty, so that a finding in Laufbahn
 * fails like any other.
 */

const SRC = path.resolve(import.meta.dirname, "../../..");
const DIRECTIONS = path.join(SRC, "features/directions");
const PACKAGES = path.resolve(SRC, "../../../packages");

const EXTENSIONS = [".tsx", ".ts", "/index.tsx", "/index.ts"];
const CODE = /\.[cm]?[jt]sx?$/;

type PackageFiles = (specifier: string) => string | null;

function workspacePackages(root: string): PackageFiles {
  const cache = new Map<string, Record<string, string> | null>();
  const exportsOf = (name: string): Record<string, string> | null => {
    if (!cache.has(name)) {
      const file = path.join(root, name, "package.json");
      const parsed = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as { exports?: Record<string, string> }) : null;
      cache.set(name, parsed?.exports ?? null);
    }
    return cache.get(name) ?? null;
  };
  return (specifier) => {
    const match = /^@linkyo\/([^/]+)(\/.*)?$/.exec(specifier);
    if (!match?.[1]) return null;
    const target = exportsOf(match[1])?.[`.${match[2] ?? ""}`];
    return target !== undefined && CODE.test(target) ? path.join(root, match[1], target) : null;
  };
}

function resolve(from: string, specifier: string, src: string): string | null {
  const base = specifier.startsWith("@/") ? path.join(src, specifier.slice(2)) : specifier.startsWith(".") ? path.resolve(path.dirname(from), specifier) : null;
  if (base === null) return null;
  if (existsSync(base) && statSync(base).isFile()) return CODE.test(base) ? base : null;
  for (const extension of EXTENSIONS) if (existsSync(`${base}${extension}`)) return `${base}${extension}`;
  throw new Error(`${path.relative(src, from)}: cannot resolve "${specifier}"`);
}

interface Module {
  client: boolean;
  /** Files it loads, statically or by `import()` (the app's own and the workspace packages' source). */
  loads: string[];
  /** Package specifiers it loads with values ("zod", "@linkyo/blocks"). */
  packages: string[];
}

interface Tree {
  src: string;
  packages: PackageFiles;
}

function read(file: string, tree: Tree): Module {
  const text = readFileSync(file, "utf8");
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const loads: string[] = [];
  const packages: string[] = [];
  const first = source.statements[0];
  const client = first !== undefined && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) && first.expression.text === "use client";
  const load = (specifier: string) => {
    const own = resolve(file, specifier, tree.src);
    if (own !== null) {
      loads.push(own);
      return;
    }
    if (specifier.startsWith(".") || specifier.startsWith("@/")) return; // an asset
    packages.push(specifier);
    const inPackage = tree.packages(specifier);
    if (inPackage !== null) loads.push(inPackage);
  };
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && node.importClause?.phaseModifier !== ts.SyntaxKind.TypeKeyword) {
      load(node.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) && !node.isTypeOnly) {
      load(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [argument] = node.arguments;
      if (argument && ts.isStringLiteral(argument)) load(argument.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { client, loads, packages };
}

/** Every module reached from `entries`, each with the chain of files that reaches it. */
function reach(entries: readonly string[], tree: Tree, parsed: Map<string, Module>): Map<string, string[]> {
  const chains = new Map<string, string[]>(entries.map((entry) => [entry, [entry]]));
  const queue = [...entries];
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    let found = parsed.get(file);
    if (found === undefined) {
      found = read(file, tree);
      parsed.set(file, found);
    }
    for (const next of found.loads) {
      if (chains.has(next)) continue;
      chains.set(next, [...(chains.get(file) ?? []), next]);
      queue.push(next);
    }
  }
  return chains;
}

interface Finding {
  /** The client module whose closure holds the import. */
  client: string;
  /** "zod", "@linkyo/blocks" or the date library's package. */
  specifier: string;
  /** From the client module to the module that imports it. */
  chain: string;
}

/** The date libraries no client code loads (ADR 0110 §24), by package; a subpath counts as its package. */
const DATE_LIBRARIES = ["moment", "moment-timezone", "dayjs", "luxon", "date-fns", "date-fns-tz", "@date-fns/tz", "@date-fns/utc", "@js-temporal/polyfill", "temporal-polyfill"];

/** The package a specifier names ("date-fns/format" → "date-fns"), or null for one that is not forbidden. */
const forbiddenPackage = (specifier: string): string | null => {
  if (specifier === "zod" || specifier.startsWith("zod/")) return "zod";
  if (specifier === "@linkyo/blocks") return specifier;
  return DATE_LIBRARIES.find((name) => specifier === name || specifier.startsWith(`${name}/`)) ?? null;
};

/** Every forbidden import in the closure of every client module the entries reach. */
function findings(entries: readonly string[], tree: Tree): Finding[] {
  const parsed = new Map<string, Module>();
  const reached = reach(entries, tree, parsed);
  const name = (file: string) => path.relative(tree.src, file).replace(/^(?:\.\.[\\/])+(?=packages[\\/])/, "");
  const found: Finding[] = [];
  for (const file of reached.keys()) {
    if (parsed.get(file)?.client !== true) continue;
    for (const [inner, chain] of reach([file], tree, parsed)) {
      for (const specifier of parsed.get(inner)?.packages ?? []) {
        const named = forbiddenPackage(specifier);
        if (named !== null) found.push({ client: name(file), specifier: named, chain: chain.map(name).join(" → ") });
      }
    }
  }
  return found;
}

/** Laufbahn's client modules: the poster folder's `laufbahn*` and `signposted*` files. */
const laufbahn = (client: string) => /^features\/directions\/poster\/(?:laufbahn|signposted)[\w-]*\.tsx?$/.test(client);

/** KNOWN: Laufbahn's client modules whose closure holds zod or the `@linkyo/blocks` root, as "<client module> <specifier>". Empty since phase L. */
const KNOWN_UNTIL_L: readonly string[] = [];

const TREE: Tree = { src: SRC, packages: workspacePackages(PACKAGES) };
const RENDERERS = ["direction-renderer.tsx", ...["poster", "gallery", "stage", "mosaic"].map((direction) => `${direction}/renderer.tsx`)].map((file) => path.join(DIRECTIONS, file));

describe("no client code of a creator page loads zod or the root of @linkyo/blocks, dynamic imports included (programme G.5)", () => {
  const all = findings(RENDERERS, TREE);
  const key = (finding: Finding) => `${finding.client} ${finding.specifier}`;

  it("walks the real graph, dynamic imports included", () => {
    const parsed = new Map<string, Module>();
    const reached = reach(RENDERERS, TREE, parsed);
    expect(reached.size).toBeGreaterThan(100);
    // Laufbahn's index comes only through signposted-bar.tsx's `next/dynamic`: the walk must reach it.
    expect(reached.has(path.join(DIRECTIONS, "poster/laufbahn-index.tsx"))).toBe(true);
    expect([...reached.keys()].filter((file) => parsed.get(file)?.client === true).length).toBeGreaterThan(10);
  });

  it("finds nothing outside Laufbahn", () => {
    expect(all.filter((finding) => !laufbahn(finding.client)).map((finding) => `${finding.specifier}: ${finding.chain}`)).toEqual([]);
  });

  it("finds in Laufbahn's client code exactly the KNOWN entries (none since phase L)", () => {
    expect([...new Set(all.filter((finding) => laufbahn(finding.client)).map(key))].sort()).toEqual([...KNOWN_UNTIL_L].sort());
  });

  describe("on a seeded tree", () => {
    const root = mkdtempSync(path.join(tmpdir(), "linkyo-client-imports-"));
    const src = path.join(root, "src");
    const packages = path.join(root, "packages");
    const poster = path.join(src, "features/directions/poster");
    const blocks = path.join(packages, "blocks");
    const seed = (file: string, text: string) => {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, text, "utf8");
    };
    seed(path.join(blocks, "package.json"), JSON.stringify({ name: "@linkyo/blocks", exports: { ".": "./src/index.ts", "./rules": "./src/rules.ts", "./schema": "./src/schema.ts" } }));
    seed(path.join(blocks, "src/index.ts"), 'export * from "./rules";\nexport * from "./schema";\n');
    seed(path.join(blocks, "src/rules.ts"), "export const visible = () => true;\n");
    seed(path.join(blocks, "src/schema.ts"), 'import { z } from "zod";\nexport const Block = z.object({});\n');
    seed(path.join(poster, "server-only.tsx"), 'import { Block } from "@linkyo/blocks";\nexport const parse = Block;\n');
    seed(path.join(poster, "good-island.tsx"), '"use client";\nimport { visible } from "@linkyo/blocks/rules";\nimport type { Block } from "@linkyo/blocks";\nexport const Island = visible as unknown as typeof Block;\n');
    seed(path.join(poster, "good.tsx"), 'import { parse } from "./server-only";\nimport { Island } from "./good-island";\nexport const R = [parse, Island];\n');
    seed(path.join(poster, "later.tsx"), 'import { Block } from "@linkyo/blocks/schema";\nexport const Later = Block;\n');
    seed(path.join(poster, "lazy-island.tsx"), '"use client";\nimport dynamic from "next/dynamic";\nexport const Island = dynamic(() => import("./later").then((m) => m.Later));\n');
    seed(path.join(poster, "lazy.tsx"), 'import { Island } from "./lazy-island";\nexport const R = Island;\n');
    seed(path.join(poster, "root-island.tsx"), '"use client";\nimport { visible } from "@linkyo/blocks";\nexport const Island = visible;\n');
    seed(path.join(poster, "root.tsx"), 'export const R = () => import("./root-island");\n');
    afterAll(() => rmSync(root, { recursive: true, force: true }));

    const tree: Tree = { src, packages: workspacePackages(packages) };
    const at = (entry: string) => findings([path.join(poster, entry)], tree).map((finding) => `${finding.specifier}: ${finding.chain}`);

    it("passes server modules that parse with zod and client modules that name a subpath or a type", () => {
      expect(at("good.tsx")).toEqual([]);
    });

    it("fails on zod reached through a client module's dynamic import", () => {
      expect(at("lazy.tsx")).toEqual(["zod: features/directions/poster/lazy-island.tsx → features/directions/poster/later.tsx → packages/blocks/src/schema.ts"]);
    });

    it("fails on the package root in a client module a server module imports dynamically, and on the zod behind it", () => {
      expect(at("root.tsx")).toEqual([
        "@linkyo/blocks: features/directions/poster/root-island.tsx",
        "zod: features/directions/poster/root-island.tsx → packages/blocks/src/index.ts → packages/blocks/src/schema.ts",
      ]);
    });
  });
});

const APP = path.join(SRC, "app");
const BOOKING_PAGES = ["b/[key]/page.tsx", "[locale]/p/[slug]/termin/page.tsx", "[locale]/termin/page.tsx"].map((file) => path.join(APP, file));
const ISLAND = path.join(SRC, "features/bookings/visitor/island");

describe("no client code of the visitor's booking pages loads zod, the root of @linkyo/blocks or a date library, dynamic imports included (ADR 0110 §24)", () => {
  it("walks the pages' real graph through the step islands to what loads on a tap", () => {
    const parsed = new Map<string, Module>();
    const reached = reach(BOOKING_PAGES, TREE, parsed);
    // Each step's island comes through island/steps.tsx's `next/dynamic`, the month grid and sheet through the step-2
    // island's `lazy`, the zone names through its `import()`: the walk must reach them all.
    for (const file of ["steps.tsx", "date-times.tsx", "details.tsx", "month-grid.tsx", "month-sheet.tsx"]) expect(reached.has(path.join(ISLAND, file))).toBe(true);
    expect(reached.has(path.join(SRC, "features/bookings/zone-names.ts"))).toBe(true);
  });

  it("finds nothing", () => {
    expect(findings(BOOKING_PAGES, TREE).map((finding) => `${finding.specifier}: ${finding.chain}`)).toEqual([]);
  });

  it("fails on a date library behind a client module's dynamic import (a seeded tree)", () => {
    const root = mkdtempSync(path.join(tmpdir(), "linkyo-booking-imports-"));
    try {
      const island = path.join(root, "src", "features", "bookings", "island");
      mkdirSync(island, { recursive: true });
      writeFileSync(path.join(island, "later.ts"), 'import { format } from "date-fns/format";\nexport const later = format;\n', "utf8");
      writeFileSync(path.join(island, "steps.tsx"), '"use client";\nexport const Step = () => import("./later");\n', "utf8");
      writeFileSync(path.join(island, "page.tsx"), 'import { Step } from "./steps";\nexport default Step;\n', "utf8");
      const tree: Tree = { src: path.join(root, "src"), packages: workspacePackages(path.join(root, "packages")) };
      expect(findings([path.join(island, "page.tsx")], tree).map((finding) => `${finding.specifier}: ${finding.chain}`)).toEqual([
        "date-fns: features/bookings/island/steps.tsx → features/bookings/island/later.ts",
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
