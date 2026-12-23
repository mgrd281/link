import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import ts from "typescript";

/**
 * What a page's first load reaches (ADR 0137): used by tests only, to keep a library or a list out of the code a page
 * loads before anyone asks for it. `features/directions/poster/client-imports.test.ts` asks a wider question about creator
 * pages (whatever may load later counts there too).
 *
 * - It starts at the `page.tsx` and the layout, template, error, not-found and loading files around it, and follows static
 *   imports through the server's files to the first files marked `"use client"`. A server file's own needs never count.
 * - From those it follows static imports through the app and the workspace packages' `exports`. `import type`,
 *   `export type` and every `import()` (in `next/dynamic` too) are skipped: they bring nothing with the first load.
 * - A name taken from a package's root counts for the file that declares it, as the build does it, where the package says
 *   `"sideEffects": false`. Without that line one name brings the whole package.
 *
 * A file is named by its path under `src` ("features/app/gate.tsx"), one of a package by its path in the repository
 * ("packages/blocks/src/rules.ts"), a library by the name it is imported by ("zod").
 */
export interface Tree {
  /** The app's `src` folder. */
  src: string;
  /** The folder of the workspace's packages. */
  packages: string;
}

const SRC = path.resolve(import.meta.dirname, "..");
export const LINKYO: Tree = { src: SRC, packages: path.resolve(SRC, "../../../packages") };

/** The files of a folder that Next.js draws around every page below it. */
const AROUND = ["layout", "template", "error", "not-found", "loading"];
const EXTENSIONS = [".tsx", ".ts", "/index.tsx", "/index.ts"];
const CODE = /\.[cm]?[jt]sx?$/;

interface Import {
  specifier: string;
  /** The names it takes; null when it takes the whole module (`import * as`, `export *`, a default, or no name at all). */
  names: string[] | null;
}

interface Module {
  /** The directive on its first line, if any: "use client" or "use server". */
  directive: string | null;
  imports: Import[];
  /** The names it declares itself, and those it hands on from another file (`export { a as b } from`). */
  declares: Set<string>;
  passes: Map<string, { specifier: string; name: string }>;
  /** The files it hands on whole (`export * from`). */
  stars: string[];
}

const modules = new Map<string, Module>();

function read(file: string): Module {
  const known = modules.get(file);
  if (known) return known;
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, false, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: Module = { directive: null, imports: [], declares: new Set(), passes: new Map(), stars: [] };
  const [first] = source.statements;
  if (first !== undefined && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression)) found.directive = first.expression.text;
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const clause = statement.importClause;
      if (clause?.phaseModifier === ts.SyntaxKind.TypeKeyword) continue;
      const named = clause?.name === undefined && clause?.namedBindings && ts.isNamedImports(clause.namedBindings) ? clause.namedBindings.elements : null;
      found.imports.push({ specifier: statement.moduleSpecifier.text, names: named?.filter((one) => !one.isTypeOnly).map((one) => (one.propertyName ?? one.name).text) ?? null });
    } else if (ts.isExportDeclaration(statement)) {
      const from = statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier) ? statement.moduleSpecifier.text : null;
      if (statement.isTypeOnly) continue;
      if (statement.exportClause && ts.isNamedExports(statement.exportClause)) {
        const taken = statement.exportClause.elements.filter((one) => !one.isTypeOnly);
        for (const one of taken) {
          if (from === null) found.declares.add(one.name.text);
          else found.passes.set(one.name.text, { specifier: from, name: (one.propertyName ?? one.name).text });
        }
        if (from !== null) found.imports.push({ specifier: from, names: taken.map((one) => (one.propertyName ?? one.name).text) });
      } else if (from !== null) {
        found.imports.push({ specifier: from, names: null });
        if (statement.exportClause === undefined) found.stars.push(from);
      }
    } else if (ts.canHaveModifiers(statement) && ts.getModifiers(statement)?.some((one) => one.kind === ts.SyntaxKind.ExportKeyword)) {
      if (ts.isVariableStatement(statement)) for (const one of statement.declarationList.declarations) if (ts.isIdentifier(one.name)) found.declares.add(one.name.text);
      if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement)) && statement.name) found.declares.add(statement.name.text);
    }
  }
  modules.set(file, found);
  return found;
}

interface Manifest {
  exports?: Record<string, string>;
  sideEffects?: unknown;
}
const manifests = new Map<string, Manifest | null>();
function manifest(folder: string): Manifest | null {
  const known = manifests.get(folder);
  if (known !== undefined) return known;
  const file = path.join(folder, "package.json");
  const parsed = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Manifest) : null;
  manifests.set(folder, parsed);
  return parsed;
}

const relative = (file: string, tree: Tree): string =>
  (file.startsWith(tree.src + path.sep) ? path.relative(tree.src, file) : path.join("packages", path.relative(tree.packages, file))).split(path.sep).join("/");

/** The code file a specifier names (the app's own, or a workspace package's source); null for a library or an asset. */
function resolve(from: string, specifier: string, tree: Tree): { file: string; pure: boolean } | null {
  const inPackage = /^@linkyo\/([^/]+)(\/.*)?$/.exec(specifier);
  if (inPackage?.[1]) {
    const folder = path.join(tree.packages, inPackage[1]);
    const found = manifest(folder);
    const target = found?.exports?.[`.${inPackage[2] ?? ""}`];
    return target !== undefined && CODE.test(target) ? { file: path.join(folder, target), pure: found?.sideEffects === false } : null;
  }
  const base = specifier.startsWith("@/") ? path.join(tree.src, specifier.slice(2)) : specifier.startsWith(".") ? path.resolve(path.dirname(from), specifier) : null;
  if (base === null) return null;
  if (existsSync(base) && statSync(base).isFile()) return CODE.test(base) ? { file: base, pure: false } : null;
  for (const extension of EXTENSIONS) if (existsSync(base + extension)) return { file: base + extension, pure: false };
  throw new Error(`${relative(from, tree)}: cannot resolve "${specifier}"`);
}

/** The file that declares `name`, looked for through a package's root; null when it is not found there. */
function declaredIn(file: string, name: string, tree: Tree): string | null {
  const found = read(file);
  if (found.declares.has(name)) return file;
  const passed = found.passes.get(name);
  const next = passed && resolve(file, passed.specifier, tree);
  if (passed && next) return declaredIn(next.file, passed.name, tree);
  for (const star of found.stars) {
    const target = resolve(file, star, tree);
    const inside = target && declaredIn(target.file, name, tree);
    if (inside) return inside;
  }
  return null;
}

interface Brought {
  files: string[];
  libraries: string[];
}
const brought = new Map<string, Brought>();

/** What a file brings with it: code files by their path, libraries by their name. */
function brings(file: string, tree: Tree): Brought {
  const known = brought.get(file);
  if (known) return known;
  const files: string[] = [];
  const libraries: string[] = [];
  for (const { specifier, names } of read(file).imports) {
    const target = resolve(file, specifier, tree);
    if (target === null) {
      if (!specifier.startsWith(".") && !specifier.startsWith("@/") && !specifier.startsWith("@linkyo/")) libraries.push(specifier);
    } else if (target.pure && names !== null) {
      const declared = names.map((name) => declaredIn(target.file, name, tree));
      files.push(...(declared.includes(null) ? [target.file] : declared.filter((one) => one !== null)));
    } else {
      files.push(target.file);
    }
  }
  const all = { files, libraries };
  brought.set(file, all);
  return all;
}

/** The pages (`page.tsx`) of a folder under `src`, by their path under `src`. */
export function pagesIn(folder: string, tree: Tree = LINKYO): string[] {
  return readdirSync(path.join(tree.src, folder), { recursive: true, encoding: "utf8" })
    .filter((file) => path.basename(file) === "page.tsx")
    .map((file) => path.posix.join(folder, file.split(path.sep).join("/")))
    .sort();
}

/**
 * Every file and library the first load of a page reaches, each with the way that leads there, from the page (or the file
 * around it) on. A file in `stopAt` is reached, but what it brings is not.
 */
export function firstLoad(page: string, { tree = LINKYO, stopAt = [] }: { tree?: Tree; stopAt?: readonly string[] } = {}): Map<string, string[]> {
  const stops = new Set(
    stopAt.map((file) => {
      const full = file.startsWith("packages/") ? path.join(tree.packages, file.slice("packages/".length)) : path.join(tree.src, file);
      if (!existsSync(full)) throw new Error(`stopAt: there is no file ${file}`);
      return full;
    }),
  );

  // The page and the files around it, then the server's files they draw, down to the first files of the browser.
  const app = path.join(tree.src, "app");
  const start = [path.join(tree.src, page)];
  for (let folder = path.dirname(path.join(tree.src, page)); folder.startsWith(app); folder = path.dirname(folder)) {
    start.push(...AROUND.map((name) => path.join(folder, `${name}.tsx`)).filter((file) => existsSync(file)));
  }
  const ways = new Map<string, string[]>(start.map((file) => [file, [relative(file, tree)]]));
  const server = [...start];
  const browser: string[] = [];
  for (let file = server.shift(); file !== undefined; file = server.shift()) {
    if (read(file).directive === "use client") {
      browser.push(file);
      continue;
    }
    for (const next of brings(file, tree).files) {
      if (ways.has(next)) continue;
      ways.set(next, [...(ways.get(file) ?? []), relative(next, tree)]);
      server.push(next);
    }
  }

  const reached = new Map<string, string[]>(browser.map((file) => [file, ways.get(file) ?? []]));
  const queue = [...browser];
  const libraries = new Map<string, string[]>();
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    // A server action ("use server") is only called from the browser, its code stays on the server.
    if (stops.has(file) || read(file).directive === "use server") continue;
    const way = reached.get(file) ?? [];
    const next = brings(file, tree);
    for (const library of next.libraries) if (!libraries.has(library)) libraries.set(library, [...way, library]);
    for (const target of next.files) {
      if (reached.has(target)) continue;
      reached.set(target, [...way, relative(target, tree)]);
      queue.push(target);
    }
  }
  return new Map([...[...reached].map(([file, way]) => [relative(file, tree), way] as const), ...libraries]);
}
