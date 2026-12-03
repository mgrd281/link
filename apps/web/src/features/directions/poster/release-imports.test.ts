import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import ts from "typescript";
import { afterAll, describe, expect, it } from "vitest";

/**
 * A release's countdown costs creator pages 0 B of JavaScript (ADR 0099, spec §11): its words are drawn on the server
 * by cards.tsx through poster/release.ts and `@linkyo/blocks/release`, and none of them ships to the browser. That
 * holds as long as no "use client" module the renderer reaches loads one of them: a client module's static imports
 * all ship with it. This guard walks the renderer's static imports and, from every client module it meets, that
 * module's own static closure, and fails on an edge into poster/release.ts, cards.tsx or a module that imports
 * `@linkyo/blocks/release`.
 *
 * Its own walk (renderer-imports.test.ts keeps Laufbahn's and is not touched): `import … from` and `export … from`
 * are followed, `import type` and `export type` are not (under `verbatimModuleSyntax` an import whose names are all
 * marked `type` inside the braces still loads its module), nor is a dynamic `import()`, which splits its target off.
 * Each module records the packages it names; the workspace's own packages (`@linkyo/*`) are followed into their
 * source through their `exports`, so a package module that reaches the release helpers counts too.
 */

const SRC = path.resolve(import.meta.dirname, "../../..");
const POSTER = path.join(SRC, "features/directions/poster");
const PACKAGES = path.resolve(SRC, "../../../packages");

const EXTENSIONS = [".tsx", ".ts", "/index.tsx", "/index.ts"];
const CODE = /\.[cm]?[jt]sx?$/;

/** The source file of a workspace package's specifier (`@linkyo/blocks/release`), from its package.json `exports`. */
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

/** The code file a relative or `@/` import names; null for a package or an asset. */
function resolve(from: string, specifier: string, src: string): string | null {
  const base = specifier.startsWith("@/") ? path.join(src, specifier.slice(2)) : specifier.startsWith(".") ? path.resolve(path.dirname(from), specifier) : null;
  if (base === null) return null;
  if (existsSync(base) && statSync(base).isFile()) return CODE.test(base) ? base : null;
  for (const extension of EXTENSIONS) if (existsSync(`${base}${extension}`)) return `${base}${extension}`;
  throw new Error(`${path.relative(src, from)}: cannot resolve "${specifier}"`);
}

interface Module {
  client: boolean;
  /** The files it loads when it loads (the app's own, and the workspace packages' source). */
  statics: string[];
  /** The package specifiers it loads ("next-intl", "@linkyo/blocks/release"). */
  packages: string[];
}

interface Tree {
  src: string;
  packages: PackageFiles;
}

function read(file: string, tree: Tree): Module {
  const text = readFileSync(file, "utf8");
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const statics: string[] = [];
  const packages: string[] = [];
  const first = source.statements[0];
  const client = first !== undefined && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) && first.expression.text === "use client";
  const load = (specifier: string) => {
    const own = resolve(file, specifier, tree.src);
    if (own !== null) {
      statics.push(own);
      return;
    }
    if (specifier.startsWith(".") || specifier.startsWith("@/")) return; // an asset
    packages.push(specifier);
    const inPackage = tree.packages(specifier);
    if (inPackage !== null) statics.push(inPackage);
  };
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) && statement.importClause?.phaseModifier !== ts.SyntaxKind.TypeKeyword) {
      load(statement.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier) && !statement.isTypeOnly) {
      load(statement.moduleSpecifier.text);
    }
  }
  return { client, statics, packages };
}

/** Every module reached from `entry` by static imports, each with the chain of files that reaches it. */
function reach(entry: string, tree: Tree, parsed: Map<string, Module>): Map<string, string[]> {
  const chains = new Map<string, string[]>([[entry, [entry]]]);
  const queue = [entry];
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    let found = parsed.get(file);
    if (found === undefined) {
      found = read(file, tree);
      parsed.set(file, found);
    }
    for (const next of found.statics) {
      if (chains.has(next)) continue;
      chains.set(next, [...(chains.get(file) ?? []), next]);
      queue.push(next);
    }
  }
  return chains;
}

const RELEASE_SUBPATH = "@linkyo/blocks/release";

/**
 * The release code the browser would load on a creator page: for each "use client" module the renderer reaches, each
 * module in its own static closure that is poster/release.ts, cards.tsx, the release module of `@linkyo/blocks` or a
 * module that imports it. Each as its chain, from the renderer through the client module to the release code.
 */
function clientReleaseEdges(entry: string, tree: Tree, poster: string, blocksRelease: string | null): string[] {
  const parsed = new Map<string, Module>();
  const fromEntry = reach(entry, tree, parsed);
  const forbidden = (file: string): boolean =>
    file === path.join(poster, "release.ts") || file === path.join(poster, "cards.tsx") || file === blocksRelease || (parsed.get(file)?.packages.includes(RELEASE_SUBPATH) ?? false);
  // The app's files from its src folder, a workspace package's from the packages folder ("packages/blocks/src/…").
  const name = (file: string) => path.relative(tree.src, file).replace(/^(?:\.\.[\\/])+(?=packages[\\/])/, "");
  const edges: string[] = [];
  for (const [file, chain] of fromEntry) {
    if (parsed.get(file)?.client !== true) continue;
    for (const [target, inner] of reach(file, tree, parsed)) {
      if (forbidden(target)) edges.push([...chain, ...inner.slice(1)].map(name).join(" → "));
    }
  }
  return edges;
}

const RENDERER = path.join(POSTER, "renderer.tsx");
const TREE: Tree = { src: SRC, packages: workspacePackages(PACKAGES) };
const BLOCKS_RELEASE = TREE.packages(RELEASE_SUBPATH);

describe("no client module on a creator page loads the release helpers (ADR 0099, 0 B on creator pages)", () => {
  it("walks the real graph: the renderer reaches cards.tsx and the release helpers on the server, and client islands", () => {
    const parsed = new Map<string, Module>();
    const reached = reach(RENDERER, TREE, parsed);
    expect(BLOCKS_RELEASE).toBe(path.join(PACKAGES, "blocks/src/release.ts"));
    for (const file of [path.join(POSTER, "cards.tsx"), path.join(POSTER, "release.ts"), BLOCKS_RELEASE ?? ""]) expect(reached.has(file), file).toBe(true);
    expect(parsed.get(path.join(POSTER, "release.ts"))?.packages).toContain(RELEASE_SUBPATH);
    expect(parsed.get(path.join(POSTER, "cards.tsx"))?.statics).toContain(path.join(POSTER, "release.ts"));
    // The client modules the guard looks into: the page's islands are among them.
    const clients = [...reached.keys()].filter((file) => parsed.get(file)?.client === true).map((file) => path.relative(SRC, file));
    expect(clients.length).toBeGreaterThan(5);
    expect(clients).toEqual(expect.arrayContaining(["features/directions/poster/live-island.tsx", "features/directions/shared/players.tsx"]));
  });

  it("finds no static edge from a client module into poster/release.ts, cards.tsx or @linkyo/blocks/release", () => {
    expect(clientReleaseEdges(RENDERER, TREE, POSTER, BLOCKS_RELEASE)).toEqual([]);
  });

  describe("on a seeded tree", () => {
    const root = mkdtempSync(path.join(tmpdir(), "linkyo-release-imports-"));
    const src = path.join(root, "src");
    const packages = path.join(root, "packages");
    const poster = path.join(src, "features/directions/poster");
    const shared = path.join(src, "features/directions/shared");
    const blocks = path.join(packages, "blocks");
    const seed = (file: string, text: string) => {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, text, "utf8");
    };
    seed(path.join(blocks, "package.json"), JSON.stringify({ name: "@linkyo/blocks", exports: { ".": "./src/index.ts", "./release": "./src/release.ts", "./events": "./src/events.ts" } }));
    seed(path.join(blocks, "src/index.ts"), 'export * from "./rules";\n');
    seed(path.join(blocks, "src/rules.ts"), "export const berlinDay = () => 1;\n");
    seed(path.join(blocks, "src/release.ts"), 'import { berlinDay } from "./rules";\nexport const releaseDaysLeft = berlinDay;\n');
    seed(path.join(blocks, "src/events.ts"), 'export { releaseDaysLeft } from "./release";\n');
    seed(path.join(shared, "platforms.tsx"), 'export const platformName = () => "Website";\n');
    seed(path.join(poster, "release.ts"), 'import { releaseDaysLeft } from "@linkyo/blocks/release";\nimport { platformName } from "../shared/platforms";\nexport const releaseStatus = [releaseDaysLeft, platformName];\n');
    seed(path.join(poster, "cards.tsx"), 'import { releaseStatus } from "./release";\nexport const FeaturedRelease = releaseStatus;\n');
    seed(path.join(poster, "good-island.tsx"), '"use client";\nimport type { releaseStatus } from "./release";\nimport { platformName } from "../shared/platforms";\nimport { berlinDay } from "@linkyo/blocks";\nexport const Island = [platformName, berlinDay] as unknown as typeof releaseStatus;\nexport const later = () => import("./release");\n');
    seed(path.join(poster, "good.tsx"), 'import { FeaturedRelease } from "./cards";\nimport { Island } from "./good-island";\nexport const R = [FeaturedRelease, Island];\n');
    seed(path.join(shared, "countdown.ts"), 'import { releaseDaysLeft } from "@linkyo/blocks/release";\nexport const countdown = releaseDaysLeft;\n');
    seed(path.join(poster, "bad-island.tsx"), '"use client";\nimport { countdown } from "@/features/directions/shared/countdown";\nexport const Island = countdown;\n');
    seed(path.join(poster, "bad.tsx"), 'import { FeaturedRelease } from "./cards";\nimport { Island } from "./bad-island";\nexport const R = [FeaturedRelease, Island];\n');
    seed(path.join(poster, "cards-island.tsx"), '"use client";\nexport { FeaturedRelease } from "./cards";\n');
    seed(path.join(poster, "worse.tsx"), 'import { FeaturedRelease } from "./cards-island";\nexport const R = FeaturedRelease;\n');
    seed(path.join(poster, "feed-island.tsx"), '"use client";\nimport { releaseDaysLeft } from "@linkyo/blocks/events";\nexport const Island = releaseDaysLeft;\n');
    seed(path.join(poster, "feed.tsx"), 'import { Island } from "./feed-island";\nexport const R = Island;\n');
    afterAll(() => rmSync(root, { recursive: true, force: true }));

    const tree: Tree = { src, packages: workspacePackages(packages) };
    const blocksRelease = path.join(blocks, "src/release.ts");
    const edges = (entry: string) => clientReleaseEdges(path.join(poster, entry), tree, poster, tree.packages(RELEASE_SUBPATH));

    it("resolves the workspace package's subpath to its source", () => {
      expect(tree.packages(RELEASE_SUBPATH)).toBe(blocksRelease);
      expect(tree.packages("@linkyo/blocks/unknown")).toBeNull();
      expect(tree.packages("next-intl")).toBeNull();
    });

    it("passes a tree whose release code is reached by server modules only, by type or dynamically from a client", () => {
      expect(edges("good.tsx")).toEqual([]);
    });

    it("fails on a client module that imports a helper importing @linkyo/blocks/release, naming the chain", () => {
      expect(edges("bad.tsx")).toEqual([
        "features/directions/poster/bad.tsx → features/directions/poster/bad-island.tsx → features/directions/shared/countdown.ts",
        "features/directions/poster/bad.tsx → features/directions/poster/bad-island.tsx → features/directions/shared/countdown.ts → packages/blocks/src/release.ts",
      ]);
    });

    it("fails on a client module that re-exports cards.tsx, and so loads poster/release.ts", () => {
      expect(edges("worse.tsx")).toEqual([
        "features/directions/poster/worse.tsx → features/directions/poster/cards-island.tsx → features/directions/poster/cards.tsx",
        "features/directions/poster/worse.tsx → features/directions/poster/cards-island.tsx → features/directions/poster/cards.tsx → features/directions/poster/release.ts",
        "features/directions/poster/worse.tsx → features/directions/poster/cards-island.tsx → features/directions/poster/cards.tsx → features/directions/poster/release.ts → packages/blocks/src/release.ts",
      ]);
    });

    it("fails on a client module whose package reaches the release module inside @linkyo/blocks", () => {
      expect(edges("feed.tsx")).toEqual(["features/directions/poster/feed.tsx → features/directions/poster/feed-island.tsx → packages/blocks/src/events.ts → packages/blocks/src/release.ts"]);
    });
  });
});
