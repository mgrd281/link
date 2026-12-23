// Which files under apps/web/src run in the visitor's browser on the pages that must stay small (creator pages, project
// pages, visitor bookings, short links, not-found). Starts at the route files, follows imports, and from every
// "use client" module on takes everything reachable (static or dynamic import) as a client file.
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { parse, rel, SRC, ts, visit, walk } from "./lib.mjs";

const ENTRY = [/^app\/u\//, /^app\/\[locale\]\/p\//, /^app\/\[locale\]\/termin/, /^app\/b\//, /^app\/i\//, /^app\/\[locale\]\/i\//, /^app\/\[locale\]\/\[\.\.\.rest\]/, /^app\/\[locale\]\/not-found/, /^app\/not-found/];
const resolve = (from, spec) => {
  const base = spec.startsWith("@/") ? join(SRC, spec.slice(2)) : spec.startsWith(".") ? join(dirname(from), spec) : null;
  if (!base) return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]) if (existsSync(c) && statSync(c).isFile()) return c;
  return null;
};
const cache = new Map();
export function importsOf(file) {
  if (cache.has(file)) return cache.get(file);
  const { sf, text } = parse(file);
  const out = [], lazy = [];
  visit(sf, (n) => {
    if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier) {
      const clause = n.importClause;
      const typeOnly = clause ? clause.isTypeOnly || (!clause.name && clause.namedBindings && ts.isNamedImports(clause.namedBindings) && clause.namedBindings.elements.length > 0 && clause.namedBindings.elements.every((e) => e.isTypeOnly)) : n.isTypeOnly;
      if (!typeOnly) out.push(n.moduleSpecifier.text);
    } else if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && ts.isStringLiteralLike(n.arguments[0])) { out.push(n.arguments[0].text); lazy.push(n.arguments[0].text); }
  });
  const value = { client: /^\s*(?:\/\*[\s\S]*?\*\/\s*|\/\/.*\n\s*)*["']use client["']/.test(text), specs: out, files: out.map((s) => resolve(file, s)).filter(Boolean), first: out.filter((s) => !lazy.includes(s)).map((s) => resolve(file, s)).filter(Boolean) };
  cache.set(file, value);
  return value;
}
export function visitorClientFiles() {
  const entries = walk(SRC).filter((f) => ENTRY.some((r) => r.test(f.slice(SRC.length + 1))) && !/\.test\./.test(f));
  const server = new Set(), client = new Set();
  const go = (file, inClient) => {
    const info = importsOf(file);
    const now = inClient || info.client;
    const seen = now ? client : server;
    if (seen.has(file)) return;
    seen.add(file);
    for (const next of info.files) go(next, now);
  };
  for (const e of entries) go(e, false);
  return { client, server };
}
/** The files in a route's first load: from its page and the layouts above it, static imports only, inside "use client". */
export function firstLoadFiles(route) {
  const dir = join(SRC, "app", route), entries = [];
  for (let d = dir; d.length >= join(SRC, "app").length; d = dirname(d)) for (const n of ["page.tsx", "layout.tsx", "template.tsx", "error.tsx", "loading.tsx", "not-found.tsx"]) if ((n !== "page.tsx" || d === dir) && existsSync(join(d, n))) entries.push(join(d, n));
  const seen = { true: new Set(), false: new Set() };
  const go = (file, inClient) => { const info = importsOf(file), now = inClient || info.client; if (seen[now].has(file)) return; seen[now].add(file); for (const f of info.first) go(f, now); };
  for (const e of entries) go(e, false);
  return seen.true;
}
if (process.argv[1].endsWith("client-graph.mjs") && process.argv[2]) {
  for (const f of [...firstLoadFiles(process.argv[2])].map(rel).sort()) console.log(f);
} else if (process.argv[1].endsWith("client-graph.mjs")) {
  const { client, server } = visitorClientFiles();
  console.log("server-side files", server.size, "client files", client.size);
  const lucide = [...client].filter((f) => importsOf(f).specs.includes("lucide-react"));
  const kitIcons = [...client].filter((f) => /\bIcon\b|\bicons\b/.test(readFileSync(f, "utf8").match(/import \{[^}]*\} from "@linkyo\/ui"/)?.[0] ?? ""));
  console.log("client files importing lucide values:", lucide.length); for (const f of lucide) console.log("  ", rel(f), kitIcons.includes(f) ? "(and Icon/icons from the kit)" : "");
  console.log("client files importing Icon/icons:", kitIcons.length); for (const f of kitIcons) console.log("  ", rel(f));
}
