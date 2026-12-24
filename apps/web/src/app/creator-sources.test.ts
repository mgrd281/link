import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import tailwindcss from "@tailwindcss/postcss";
import postcss from "postcss";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Creator pages have a style sheet of their own, creator.css, and the booking pages one that builds on it, booking.css.
 * Neither finds a class by itself (`source(none)`): each folder has a line there. A class that is missing shows only as a
 * page without that style; no type and no lint rule sees it. So both sheets are compiled here with the build's own
 * plugin, and the code the pages under `app/u` and `app/b` draw with is walked, server files and `import()` included:
 *
 * 1. every file that carries classes is one Tailwind reads for the sheet of that page;
 * 2. none of them wears what only the global sheet has: a class of the website's part (styles/marketing.css), a class or
 *    a mark of the dashboard's (styles/dashboard.css).
 */
const APP = import.meta.dirname;
const SRC = path.dirname(APP);
const WEB = path.dirname(SRC);
const PACKAGES = path.resolve(WEB, "../../packages");

const CODE = /\.[cm]?[jt]sx?$/;
const EXTENSIONS = [".tsx", ".ts", "/index.tsx", "/index.ts"];
/** What Next.js draws of a route folder. */
const DRAWN = /^(?:page|layout|template|error|not-found|loading)\.tsx$/;

interface Load {
  specifier: string;
  /** The names it takes; null when it takes the whole module. */
  names: string[] | null;
}

interface Module {
  loads: Load[];
  declares: Set<string>;
  /** The names it hands on from another file, and the files it hands on whole. */
  passes: Map<string, { specifier: string; name: string }>;
  stars: string[];
}

const modules = new Map<string, Module>();

function read(file: string): Module {
  const known = modules.get(file);
  if (known) return known;
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, false, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: Module = { loads: [], declares: new Set(), passes: new Map(), stars: [] };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause;
      if (clause?.phaseModifier === ts.SyntaxKind.TypeKeyword) return;
      const named = clause?.name === undefined && clause?.namedBindings && ts.isNamedImports(clause.namedBindings) ? clause.namedBindings.elements : null;
      found.loads.push({ specifier: node.moduleSpecifier.text, names: named?.filter((one) => !one.isTypeOnly).map((one) => (one.propertyName ?? one.name).text) ?? null });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) && !node.isTypeOnly) {
      const specifier = node.moduleSpecifier.text;
      found.loads.push({ specifier, names: null });
      if (node.exportClause && ts.isNamedExports(node.exportClause)) for (const one of node.exportClause.elements) found.passes.set(one.name.text, { specifier, name: (one.propertyName ?? one.name).text });
      else found.stars.push(specifier);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [argument] = node.arguments;
      if (argument && ts.isStringLiteral(argument)) found.loads.push({ specifier: argument.text, names: null });
    } else if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isEnumDeclaration(node) || ts.isVariableDeclaration(node)) && node.name && ts.isIdentifier(node.name)) {
      found.declares.add(node.name.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  modules.set(file, found);
  return found;
}

const manifest = (name: string) => JSON.parse(readFileSync(path.join(PACKAGES, name, "package.json"), "utf8")) as { exports: Record<string, string>; sideEffects?: unknown };

/** The code file a specifier names, the app's own or a workspace package's; null for a library or an asset. */
function resolve(from: string, specifier: string): { file: string; pure: boolean } | null {
  const [, name, inside = ""] = /^@linkyo\/([^/]+)(\/.*)?$/.exec(specifier) ?? [];
  if (name !== undefined) {
    const { exports, sideEffects } = manifest(name);
    const target = exports[`.${inside}`];
    return target !== undefined && CODE.test(target) ? { file: path.join(PACKAGES, name, target), pure: sideEffects === false } : null;
  }
  const base = specifier.startsWith("@/") ? path.join(SRC, specifier.slice(2)) : specifier.startsWith(".") ? path.resolve(path.dirname(from), specifier) : null;
  if (base === null) return null;
  if (existsSync(base) && statSync(base).isFile()) return CODE.test(base) ? { file: base, pure: false } : null;
  const file = EXTENSIONS.map((extension) => base + extension).find((candidate) => existsSync(candidate));
  if (file === undefined) throw new Error(`${path.relative(SRC, from)}: cannot resolve "${specifier}"`);
  return { file, pure: false };
}

/** The file that declares `name` or takes it from a library, looked for through a package's root; null when none does. */
function declaredIn(file: string, name: string): string | null {
  const { declares, passes, stars } = read(file);
  if (declares.has(name)) return file;
  const passed = passes.get(name);
  if (passed) {
    const next = resolve(file, passed.specifier);
    return next ? declaredIn(next.file, passed.name) : file;
  }
  for (const star of stars) {
    const target = resolve(file, star);
    const found = target && declaredIn(target.file, name);
    if (found) return found;
  }
  return null;
}

/** Every file the pages of a route folder and what Next.js draws around them reach, with the way that leads there. */
function reached(folder: string): Map<string, string[]> {
  const start = readdirSync(path.join(APP, folder), { recursive: true, encoding: "utf8" })
    .filter((file) => DRAWN.test(path.basename(file)))
    .map((file) => path.join(APP, folder, file));
  // The root error page stands on the sheet of the page that failed until its own screen has loaded.
  start.push(path.join(APP, "global-error.tsx"));
  const ways = new Map(start.map((file) => [file, [file]]));
  for (const [file, way] of ways) {
    for (const { specifier, names } of read(file).loads) {
      const target = resolve(file, specifier);
      if (target === null) continue;
      // One name of the kit brings the file that declares it, not the kit (`"sideEffects": false`), as in the build.
      for (const next of target.pure && names !== null ? names.map((name) => declaredIn(target.file, name) ?? target.file) : [target.file]) if (!ways.has(next)) ways.set(next, [...way, next]);
    }
  }
  return ways;
}

/** The files Tailwind reads for a sheet, and the CSS it makes of them. */
async function compiled(sheet: string): Promise<{ files: Set<string>; css: string }> {
  const from = path.join(APP, sheet);
  const { css, messages } = await postcss([tailwindcss({ base: WEB, optimize: false })]).process(readFileSync(from, "utf8"), { from });
  return { css, files: new Set(messages.flatMap((message) => (message.type === "dependency" ? [String(message.file)] : []))) };
}

const named = (file: string) => (file.startsWith(SRC) ? path.relative(SRC, file) : path.relative(path.dirname(PACKAGES), file));
/** Files of classes: components, and lists of class names by their name (`styles.ts`, `events-classes.ts`). */
const carriesClasses = (file: string) => (file.endsWith(".tsx") ? /\bclassName\b/.test(readFileSync(file, "utf8")) : /(?:^|[/-])(?:styles|classes)\.ts$/.test(file));

const part = (file: string) => readFileSync(path.join(APP, "styles", file), "utf8").replaceAll(/\/\*[\s\S]*?\*\//g, "");
const utilities = (css: string) => [...css.matchAll(/^@utility ([\w-]+)/gm)].map(([, name = ""]) => name);
const WEBSITE = utilities(part("marketing.css"));
/** Its classes, and the attributes its rules know the dashboard's screens by. */
const DASHBOARD = [...utilities(part("dashboard.css")), ...new Set([...part("dashboard.css").matchAll(/\[(data-[a-z-]+)/g)].map(([, name = ""]) => name))];

/**
 * Reached, but never drawn on these sheets: the kit's sheet names the toast's place on the screen, and these pages show no
 * toast; the root error page's full screen brings the global sheet itself.
 */
const NEVER_DRAWN = new Set(["packages/ui/src/toast.tsx", "features/errors/global-error-screen.tsx"]);

describe.each([
  { folder: "u", sheet: "creator.css", least: 150 },
  { folder: "b", sheet: "b/[key]/booking.css", least: 100 },
])("the pages under app/$folder and $sheet", ({ folder, sheet, least }) => {
  const ways = reached(folder);
  const files = [...ways.keys()].filter((file) => carriesClasses(file) && !NEVER_DRAWN.has(named(file)));

  it("the walk reaches the pages' code, server files and what loads later included", () => {
    expect(ways.size).toBeGreaterThan(least);
    const all = [...ways.keys()].map(named);
    expect(all).toContain("features/creator/creator-not-found.tsx");
    expect(all).toContain(folder === "u" ? "features/directions/poster/laufbahn-index.tsx" : "features/bookings/visitor/island/month-sheet.tsx");
  });

  it("the sheet reads every file that carries classes", async () => {
    const { files: read } = await compiled(sheet);
    expect(files.filter((file) => !read.has(file)).map((file) => (ways.get(file) ?? []).map(named).join(" → "))).toEqual([]);
  });

  it("none of these files wears a class of the website's part, or a class or a mark of the dashboard's", () => {
    const wears = new RegExp(`(?<![\\w-])(?:${[...WEBSITE, ...DASHBOARD].join("|")})(?![\\w-])`, "g");
    expect(files.flatMap((file) => (readFileSync(file, "utf8").match(wears) ?? []).map((name) => `${named(file)}: ${name}`))).toEqual([]);
  });
});

it("the website's and the dashboard's parts are known by their classes and marks", () => {
  expect(WEBSITE.length).toBeGreaterThan(40);
  expect(WEBSITE).not.toContain("mk-no-scrollbar");
  expect(DASHBOARD).toEqual(expect.arrayContaining(["w-preview-column", "data-tabbar", "data-grouped", "data-app-toolbar", "data-sticky-preview", "data-preview-aside"]));
});
