/**
 * The QR code of a creator page on computers (ADR 0101) adds 0 B of page code: the box is a server component that
 * draws plain markup, and creator pages never load the encoder in the browser. This guard reads the code, so it holds
 * for every build:
 *
 * - `uqr` (the encoder) is imported only by lib/qr.ts and the owner's share sheet (share-qr.tsx);
 * - lib/qr.ts is pure: no directive, and no "@/" import (the e2e imports it by its relative path);
 * - the rules (desktop-qr.ts) and the view (desktop-qr-view.tsx) carry no directive and call no React hook, so a server
 *   component renders them and no client boundary is drawn around them; the view takes nothing server-only, so the
 *   dashboard's previews can draw it too;
 * - the server component (desktop-qr-box.tsx) is imported only by the four creator routes.
 *
 * The dashboard's lazy previews and their inner module get their own rule with them.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(import.meta.dirname, "../..");

/** The four creator routes that place the box after the page (spec §5.1). */
const CREATOR_ROUTES = ["app/u/[username]/page.tsx", "app/u/[username]/[project]/page.tsx", "app/[locale]/p/[slug]/page.tsx", "app/[locale]/p/[slug]/[project]/page.tsx"];

interface Import {
  file: string;
  /** The module as written for a package; our own files as a path under src without its extension. */
  specifier: string;
  /** `import("…")`, not a static import. */
  dynamic: boolean;
  typeOnly: boolean;
  /** The names it imports (static imports only). */
  names: string[];
}

interface Source {
  file: string;
  ast: ts.SourceFile;
  imports: Import[];
}

const parse = (file: string, text: string): ts.SourceFile => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

/** Every source file under src (tests aside) that mentions the encoder or the box, with its imports. */
function sources(): Source[] {
  const found: Source[] = [];
  const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith(".d.ts"));
  for (const name of files) {
    const file = name.split(path.sep).join("/");
    const text = readFileSync(path.join(SRC, file), "utf8");
    if (!["uqr", "lib/qr", "desktop-qr"].some((needle) => text.includes(needle))) continue;
    const ast = parse(file, text);
    const resolve = (specifier: string) =>
      specifier.startsWith("@/") ? specifier.slice(2) : specifier.startsWith(".") ? path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier)) : specifier;
    const imports: Import[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        const clause = node.importClause;
        const bindings = clause?.namedBindings;
        const names = [...(clause?.name ? [clause.name.text] : []), ...(bindings && ts.isNamedImports(bindings) ? bindings.elements.map((element) => (element.propertyName ?? element.name).text) : [])];
        imports.push({ file, specifier: resolve(node.moduleSpecifier.text), dynamic: false, typeOnly: clause?.phaseModifier === ts.SyntaxKind.TypeKeyword, names });
      } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        imports.push({ file, specifier: resolve(node.moduleSpecifier.text), dynamic: false, typeOnly: node.isTypeOnly, names: [] });
      } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const [argument] = node.arguments;
        if (argument && ts.isStringLiteral(argument)) imports.push({ file, specifier: resolve(argument.text), dynamic: true, typeOnly: false, names: [] });
      }
      node.forEachChild(visit);
    };
    visit(ast);
    found.push({ file, ast, imports });
  }
  return found;
}

/** The file's directive prologue ("use client", "use server", …). */
function directives(ast: ts.SourceFile): string[] {
  const out: string[] = [];
  for (const statement of ast.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break;
    out.push(statement.expression.text);
  }
  return out;
}

const HOOK = /^use[A-Z0-9]/;

/** Every hook the file calls (`useX(…)` or `React.useX(…)`) or imports by name. */
function hooks(source: Source): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : "";
      if (HOOK.test(name)) found.push(name);
    }
    node.forEachChild(visit);
  };
  visit(source.ast);
  for (const entry of source.imports) found.push(...entry.names.filter((name) => HOOK.test(name)));
  return found;
}

describe("the desktop QR code's boundaries (ADR 0101)", () => {
  const all = sources();
  const byFile = new Map(all.map((source) => [source.file, source]));
  const source = (file: string): Source => {
    const found = byFile.get(file);
    if (!found) throw new Error(`${file} not found`);
    return found;
  };
  const importersOf = (target: string) => all.flatMap(({ imports }) => imports).filter((entry) => entry.specifier === target && !entry.typeOnly);

  it("imports the encoder only in lib/qr.ts and the owner's share sheet", () => {
    expect([...new Set(importersOf("uqr").map(({ file }) => file))].sort()).toEqual(["features/app/share-qr.tsx", "lib/qr.ts"]);
  });

  it("keeps lib/qr.ts pure: no directive, no \"@/\" import, only the encoder and the theme engine", () => {
    const qr = source("lib/qr.ts");
    expect(directives(qr.ast)).toEqual([]);
    expect(qr.imports.map(({ specifier }) => specifier).sort()).toEqual(["@linkyo/tokens/creator", "uqr"]);
    expect(qr.imports.filter(({ specifier }) => !specifier.startsWith("@linkyo/") && specifier !== "uqr")).toEqual([]);
  });

  it("keeps the rules and the view free of directives and React hooks; the view takes nothing server-only", () => {
    for (const file of ["features/creator/desktop-qr.ts", "features/creator/desktop-qr-view.tsx"]) {
      const pure = source(file);
      expect(directives(pure.ast), file).toEqual([]);
      expect(hooks(pure), file).toEqual([]);
    }
    const view = source("features/creator/desktop-qr-view.tsx");
    for (const { specifier } of view.imports) {
      expect(specifier, specifier).not.toMatch(/^(next-intl\/server|server-only|next\/headers|next\/cache)$/);
      expect(specifier, specifier).not.toMatch(/\/server(\/|$)/);
      expect(specifier, specifier).not.toBe("features/creator/desktop-qr-box");
    }
  });

  it("draws the box on the server only, imported by the creator routes and nowhere else", () => {
    const box = source("features/creator/desktop-qr-box.tsx");
    expect(directives(box.ast)).toEqual([]);
    expect(box.imports.map(({ specifier }) => specifier)).toContain("next-intl/server");
    for (const entry of importersOf("features/creator/desktop-qr-box")) {
      expect(CREATOR_ROUTES, entry.file).toContain(entry.file);
      expect(entry.dynamic, entry.file).toBe(false);
    }
  });

  it("finds the imports it guards (the probe would pass on nothing)", () => {
    expect(importersOf("lib/qr").map(({ file }) => file)).toEqual(expect.arrayContaining(["features/app/share-qr.tsx", "features/creator/desktop-qr-box.tsx"]));
    expect(importersOf("features/creator/desktop-qr-view").map(({ file }) => file)).toContain("features/creator/desktop-qr-box.tsx");
    expect(hooks({ file: "probe.tsx", ast: parse("probe.tsx", "import { useId } from 'react'; const a = useState(0); React.useMemo(() => 1, []);"), imports: [{ file: "probe.tsx", specifier: "react", dynamic: false, typeOnly: false, names: ["useId"] }] }).sort()).toEqual([
      "useId",
      "useMemo",
      "useState",
    ]);
    expect(directives(parse("probe.ts", '"use client";\nexport const a = 1;'))).toEqual(["use client"]);
  });
});
