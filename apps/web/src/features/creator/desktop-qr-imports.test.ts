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
 * - the server component (desktop-qr-box.tsx) is imported by exactly the four creator routes, and each draws it right
 *   after the page (PosterRenderer or ProjectPage), behind `desktopQrShown`, with the address its surface holds: other
 *   lanes add their route-level siblings after it (build plan §3.2);
 * - the dashboard draws the box lazily: its inner module (desktop-qr-inner.tsx, which carries the encoder and the view)
 *   is reached only through `next/dynamic(…, { ssr: false })` in desktop-qr-lazy.tsx, so no dashboard first load and
 *   no server render of a screen carries `uqr` (spec §11); the view is drawn only by the box and that inner module, and
 *   lib/qr.ts is loaded only by them and the owner's share sheet (itself loaded lazily, share-tools.tsx);
 * - "View my page" draws its box inside OwnerPreview right after the page, before the owner bar's spacer (spec §3.3).
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(import.meta.dirname, "../..");

/** The dashboard's way in (`next/dynamic`) and the module it loads lazily, with the encoder and the view. */
const LAZY = "features/app/desktop-qr-lazy.tsx";
const INNER = "features/app/desktop-qr-inner";

/** The four creator routes that place the box after the page (spec §5.1). */
const CREATOR_ROUTES = ["app/u/[username]/page.tsx", "app/u/[username]/[project]/page.tsx", "app/[locale]/p/[slug]/page.tsx", "app/[locale]/p/[slug]/[project]/page.tsx"];

/**
 * Where each route draws the box (spec §5.1, §5.2): the page element right before it, the sibling right after it (none
 * on the project routes), the helper that makes its address and whether it keeps room for Linkyo's dock.
 */
const PLACEMENT: Record<string, { before: string; after: string | null; url: string; dock: boolean }> = {
  "app/u/[username]/page.tsx": { before: "PosterRenderer", after: "CreatorLegal", url: "desktopQrUrl", dock: false },
  "app/u/[username]/[project]/page.tsx": { before: "ProjectPage", after: null, url: "desktopQrUrl", dock: false },
  "app/[locale]/p/[slug]/page.tsx": { before: "PosterRenderer", after: "RotationAddress", url: "exampleQrUrl", dock: true },
  "app/[locale]/p/[slug]/[project]/page.tsx": { before: "ProjectPage", after: null, url: "exampleQrUrl", dock: true },
};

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

/** Every source file under src (tests aside) that mentions the encoder, the box, the share sheet or the second step's code, with its imports. */
function sources(): Source[] {
  const found: Source[] = [];
  const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith(".d.ts"));
  for (const name of files) {
    const file = name.split(path.sep).join("/");
    const text = readFileSync(path.join(SRC, file), "utf8");
    if (!["uqr", "lib/qr", "desktop-qr", "share-qr", "setup-qr"].some((needle) => text.includes(needle))) continue;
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

/** The tag of a JSX element (in any parentheses), or null for anything else. */
function tagOf(node: ts.Node): string | null {
  if (ts.isParenthesizedExpression(node)) return tagOf(node.expression);
  if (ts.isJsxSelfClosingElement(node)) return node.tagName.getText();
  if (ts.isJsxElement(node)) return node.openingElement.tagName.getText();
  return null;
}

/** Every JSX element (self-closing or not) under a node, the node included. */
function elements(root: ts.Node): (ts.JsxSelfClosingElement | ts.JsxElement)[] {
  const found: (ts.JsxSelfClosingElement | ts.JsxElement)[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxElement(node)) found.push(node);
    node.forEachChild(visit);
  };
  visit(root);
  return found;
}

/**
 * A fragment's children as they render: no whitespace text, no `{/* comment *\/}`. A child `{cond ? <X /> : null}`
 * stands for the element it draws.
 */
function rendered(children: ts.NodeArray<ts.JsxChild>): ts.JsxChild[] {
  return children.filter((child) => !(ts.isJsxText(child) && child.containsOnlyTriviaWhiteSpaces) && !(ts.isJsxExpression(child) && child.expression === undefined));
}

/** The tag a rendered child draws: its own, or the element of `{cond ? <X /> : null}` / `{cond && <X />}`. */
function drawn(child: ts.JsxChild): string | null {
  const own = tagOf(child);
  if (own) return own;
  if (!ts.isJsxExpression(child) || !child.expression) return null;
  const { expression } = child;
  if (ts.isConditionalExpression(expression)) return tagOf(expression.whenTrue);
  if (ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return tagOf(expression.right);
  return null;
}

/**
 * The `dynamic(…)` call (from next/dynamic, under whatever name it is imported) around an `import("…")`, with the
 * import in its loader (the first argument), or null.
 */
function dynamicAround(node: ts.Node, names: readonly string[]): ts.CallExpression | null {
  let child: ts.Node = node;
  for (let parent = node.parent; ; child = parent, parent = parent.parent) {
    if (ts.isSourceFile(parent)) return null;
    if (ts.isCallExpression(parent) && ts.isIdentifier(parent.expression) && names.includes(parent.expression.text)) return parent.arguments[0] === child ? parent : null;
  }
}

/** Whether a `dynamic(…)` call's options say `ssr: false`. */
function clientOnly(call: ts.CallExpression): boolean {
  const options = call.arguments[1];
  if (!options || !ts.isObjectLiteralExpression(options)) return false;
  return options.properties.some((property) => ts.isPropertyAssignment(property) && property.name.getText() === "ssr" && property.initializer.kind === ts.SyntaxKind.FalseKeyword);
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

  it("draws the box on the server only, imported by exactly the four creator routes", () => {
    const box = source("features/creator/desktop-qr-box.tsx");
    expect(directives(box.ast)).toEqual([]);
    expect(box.imports.map(({ specifier }) => specifier)).toContain("next-intl/server");
    const importers = importersOf("features/creator/desktop-qr-box");
    expect([...new Set(importers.map(({ file }) => file))].sort()).toEqual([...CREATOR_ROUTES].sort());
    for (const entry of importers) {
      expect(entry.dynamic, entry.file).toBe(false);
      expect(entry.names, entry.file).toEqual(["DesktopQrBox"]);
    }
  });

  it.each(CREATOR_ROUTES)("%s draws the box once, right after the page, behind the page's own switch", (file) => {
    const route = source(file);
    const place = PLACEMENT[file];
    if (!place) throw new Error(`${file} has no placement row`);
    const boxes = elements(route.ast).filter((node) => tagOf(node) === "DesktopQrBox");
    expect(boxes).toHaveLength(1);
    const [box] = boxes;
    if (!box) return;
    // `{desktopQrShown(…) ? <DesktopQrBox … /> : null}`, a child of the fragment the route returns.
    let gate: ts.Node = box.parent;
    while (ts.isParenthesizedExpression(gate)) gate = gate.parent;
    expect(ts.isConditionalExpression(gate), file).toBe(true);
    if (!ts.isConditionalExpression(gate)) return;
    expect(ts.isCallExpression(gate.condition) && gate.condition.expression.getText(), file).toBe("desktopQrShown");
    expect(gate.whenFalse.kind, file).toBe(ts.SyntaxKind.NullKeyword);
    const container = gate.parent;
    const fragment = container.parent;
    expect(ts.isJsxExpression(container) && ts.isJsxFragment(fragment), file).toBe(true);
    if (!ts.isJsxFragment(fragment)) return;
    const children = rendered(fragment.children).map(drawn);
    const at = children.indexOf("DesktopQrBox");
    expect(children[at - 1], file).toBe(place.before);
    expect(children[at + 1] ?? null, file).toBe(place.after);
    // The address its surface holds (§2.6) and, on /p, room for the dock.
    const attributes = new Map(
      (ts.isJsxSelfClosingElement(box) ? box.attributes : box.openingElement.attributes).properties.flatMap((attribute) =>
        ts.isJsxAttribute(attribute) ? [[attribute.name.getText(), attribute.initializer] as const] : [],
      ),
    );
    const url = attributes.get("url");
    const call = url && ts.isJsxExpression(url) ? url.expression : undefined;
    expect(call && ts.isCallExpression(call) ? call.expression.getText() : null, file).toBe(place.url);
    const foot = attributes.get("foot");
    // One preview (Chili Massage) has a plain foot; what every other example gets stands after the colon.
    const choice = foot && ts.isJsxExpression(foot) ? foot.expression : undefined;
    const usual = choice && ts.isConditionalExpression(choice) ? choice.whenFalse : foot;
    expect(usual && ts.isStringLiteral(usual) ? usual.text : null, file).toBe(place.dock ? "dock" : null);
    for (const name of ["config", "theme", "locale", "fit"]) expect(attributes.has(name), `${file}: ${name}`).toBe(true);
  });

  it("reaches the dashboard's inner module only lazily, from desktop-qr-lazy.tsx, drawn in the browser only", () => {
    const lazy = source(LAZY);
    const inner = source(`${INNER}.tsx`);
    expect(directives(lazy.ast)).toEqual(["use client"]);
    expect(directives(inner.ast)).toEqual(["use client"]);
    // Every way to the inner module is a dynamic import in the lazy module (type-only imports carry no code).
    const importers = importersOf(INNER);
    expect(importers.length).toBeGreaterThan(0);
    for (const entry of importers) {
      expect(entry.file).toBe(LAZY);
      expect(entry.dynamic, entry.file).toBe(true);
    }
    // Each of those imports is the loader of a next/dynamic call with `ssr: false`.
    const names = lazy.imports.filter(({ specifier }) => specifier === "next/dynamic").flatMap(({ names: imported }) => imported);
    expect(names.length).toBeGreaterThan(0);
    const loads: ts.CallExpression[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) loads.push(node);
      node.forEachChild(visit);
    };
    visit(lazy.ast);
    expect(loads.length).toBe(importers.length);
    for (const load of loads) {
      const call = dynamicAround(load, names);
      expect(call, load.getText()).not.toBeNull();
      if (call) expect(clientOnly(call), call.getText()).toBe(true);
    }
    // The lazy module itself carries neither the encoder nor the view.
    for (const { specifier, dynamic, typeOnly } of lazy.imports) {
      if (dynamic || typeOnly) continue;
      expect(["uqr", "lib/qr", "features/creator/desktop-qr-view"], specifier).not.toContain(specifier);
    }
  });

  it("draws \"View my page\"'s box inside OwnerPreview, right after the page's wrapper, so the owner bar's spacer stays last", () => {
    const file = "features/app/own-page-screen.tsx";
    const screen = source(file);
    expect(screen.imports.filter(({ names }) => names.includes("OwnerDesktopQr")).map(({ specifier, dynamic }) => ({ specifier, dynamic }))).toEqual([
      { specifier: "features/app/desktop-qr-lazy", dynamic: false },
    ]);
    const previews = elements(screen.ast).filter((node): node is ts.JsxElement => ts.isJsxElement(node) && tagOf(node) === "OwnerPreview");
    expect(previews).toHaveLength(1);
    const [preview] = previews;
    if (!preview) return;
    // `<div className="contents">` holds the page; `{qr ? <OwnerDesktopQr … /> : null}` follows it, and nothing else.
    const children = rendered(preview.children);
    expect(children.map(drawn)).toEqual(["div", "OwnerDesktopQr"]);
    const [wrapper] = children;
    expect(wrapper && elements(wrapper).some((node) => tagOf(node) === "PosterRenderer")).toBe(true);
    expect(wrapper && ts.isJsxElement(wrapper) ? wrapper.openingElement.attributes.getText() : "").toContain('className="contents"');
    expect(elements(screen.ast).filter((node) => tagOf(node) === "OwnerDesktopQr")).toHaveLength(1);
  });

  it("draws the view only from the box and the dashboard's inner module, and loads the encoder only with them, the share sheet and the team's second step", () => {
    expect([...new Set(importersOf("features/creator/desktop-qr-view").map(({ file }) => file))].sort()).toEqual(["features/app/desktop-qr-inner.tsx", "features/creator/desktop-qr-box.tsx"]);
    expect([...new Set(importersOf("lib/qr").map(({ file }) => file))].sort()).toEqual([
      "features/admin/mfa/setup-qr.tsx",
      "features/app/desktop-qr-inner.tsx",
      "features/app/share-qr.tsx",
      "features/creator/desktop-qr-box.tsx",
    ]);
    // The share sheet and the set-up of the team's second step (ADR 0128) are themselves loaded lazily, in the browser only.
    for (const lazy of ["features/app/share-qr", "features/admin/mfa/setup-qr"]) {
      const importers = importersOf(lazy);
      expect(importers.length, lazy).toBeGreaterThan(0);
      for (const entry of importers) expect(entry.dynamic, entry.file).toBe(true);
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
    expect(importersOf(INNER).map(({ file }) => file)).toContain(LAZY);
    // The ssr check reads the options, and finds no dynamic() around an import outside its loader.
    const probe = parse("probe.tsx", 'import dynamic from "next/dynamic";\nconst A = dynamic(() => import("./a"), { ssr: false });\nconst B = dynamic(() => import("./b"));\nconst C = load(import("./c"));');
    const found: ts.CallExpression[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) found.push(node);
      node.forEachChild(visit);
    };
    visit(probe);
    expect(found.map((load) => { const call = dynamicAround(load, ["dynamic"]); return call ? clientOnly(call) : null; })).toEqual([true, false, null]);
  });
});
