// Shared by the survey scripts and the codemods: reads a repository copy, finds areas, parses TSX with TypeScript.
import { createRequire } from "node:module";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

export const REPO = process.env.REPO ?? "/home/user/link-prod";
/** TypeScript comes from the checkout itself: its dependencies must be installed. */
export const ts = createRequire(join(REPO, "apps/web/package.json"))("typescript");
export const SRC = join(REPO, "apps/web/src");

export function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!/^(node_modules|\.next.*|dist)$/.test(entry.name)) walk(full, out);
    } else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

export const isTest = (file) => /\.test\.tsx?$|vitest/.test(file);

/** The area a file belongs to (one owner per area). */
export function areaOf(file) {
  const p = relative(SRC, file);
  if (/^features\/previews\/chili|^features\/previews\//.test(p)) return "previews";
  if (/^features\/legal\/|^app\/\[locale\]\/\(legal\)/.test(p)) return "legal";
  if (/^features\/(app\/bookings|bookings|admin\/bookings)\/|^app\/b\/|^app\/\[locale\]\/termin|^app\/\[locale\]\/app\/\(shell\)\/bookings|^app\/\[locale\]\/admin\/\(shell\)\/bookings/.test(p)) return "bookings";
  if (/^features\/(directions|creator|media-kit|event-feeds|documents)\/|^app\/u\/|^app\/\[locale\]\/(p|directions)\//.test(p) || /^features\/share\//.test(p)) return "creator";
  if (/^features\/admin\/|^app\/\[locale\]\/admin/.test(p)) return "admin";
  if (/^features\/app\/|^app\/\[locale\]\/app/.test(p)) return "app";
  if (/^features\/ai\//.test(p)) return "ai";
  if (/^features\/(marketing|search|help|examples)\/|^components\/|^app\/\[locale\]\/(funktionen|hilfe|kontakt|portfolio|service|sicherheit|templates|ueber-uns|changelog|page|opengraph|i\/|error|not-found|layout|\[\.\.\.rest\])/.test(p)) return "marketing";
  if (/^features\/(account|payments|moderation)\/|^app\/\[locale\]\/(checkout|kuendigen|melden|\(auth\))/.test(p)) return "account-pay";
  if (/^features\/design-system\/|^app\/\[locale\]\/design/.test(p)) return "design";
  if (/^features\/errors\/|^app\/global/.test(p)) return "errors";
  return "other";
}

/** One area, several ("marketing,errors") or "all". */
export const inArea = (file, areas) => areas === "all" || areas.split(",").includes(areaOf(file));

export function parse(file) {
  const text = readFileSync(file, "utf8");
  return { text, sf: ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS) };
}

export function visit(node, fn) {
  fn(node);
  ts.forEachChild(node, (child) => visit(child, fn));
}

/** Every string literal's text inside an expression (the static classes of a className). */
export function strings(node) {
  const out = [];
  visit(node, (n) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || n.kind === ts.SyntaxKind.TemplateHead || n.kind === ts.SyntaxKind.TemplateMiddle || n.kind === ts.SyntaxKind.TemplateTail) out.push(n.text);
  });
  return out;
}

export const lineOf = (sf, node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
export const rel = (file) => relative(REPO, file);

/** glyph → meanings in the registry (`icons`), read from the file. */
export function registry() {
  const { sf } = parse(join(REPO, "packages/ui/src/icons.ts"));
  const imported = new Map();
  const map = new Map();
  const meanings = new Map();
  visit(sf, (n) => {
    if (ts.isImportDeclaration(n) && n.moduleSpecifier.text === "lucide-react") {
      for (const s of n.importClause.namedBindings.elements) imported.set(s.name.text, (s.propertyName ?? s.name).text);
    }
    if (ts.isVariableDeclaration(n) && n.name.getText(sf) === "icons") {
      let init = n.initializer;
      while (!ts.isObjectLiteralExpression(init)) init = init.expression;
      for (const p of init.properties) {
        const glyph = imported.get(p.initializer.getText(sf));
        meanings.set(p.name.text, glyph);
        map.set(glyph, [...(map.get(glyph) ?? []), p.name.text]);
      }
    }
  });
  return { byGlyph: map, meanings, imported: new Set(imported.values()) };
}
