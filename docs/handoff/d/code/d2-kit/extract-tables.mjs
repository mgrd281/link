// Before codemod-icons: moves each pictogram table (content key → glyph) into a file of its own named *-icons.ts, where
// lucide may be imported directly. Only the statement moves; the words, keys and glyphs stay as they are.
//   REPO=<copy> node extract-tables.mjs <area|all>
import { existsSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { areaOf, inArea, parse, rel, SRC, ts, visit, walk } from "./lib.mjs";
import { FileEdit } from "./edits.mjs";

const TABLES = [
  ["features/app/welcome-screen.tsx", ["KIND_ICONS"], "features/app/kind-icons.ts", {}],
  ["features/admin/activity-screen.tsx", ["ICONS"], "features/admin/activity-icons.ts", { ICONS: "ACTIVITY_ICONS" }],
  ["features/app/bookings/ui.ts", ["STATUS_LOOK", "MAIL_LOOK"], "features/app/bookings/look-icons.ts", {}],
  ["features/directions/editor/ui.tsx", ["blockIcon"], "features/directions/shared/block-icons.ts", {}],
  ["features/marketing/playground.tsx", ["TYPE_ICONS"], "features/marketing/type-icons.ts", {}],
  ["features/marketing/portfolio/landing.tsx", ["PROJECT_PARTS"], "features/marketing/portfolio/part-icons.ts", {}],
  ["features/marketing/portfolio/fields.tsx", ["ICONS"], "features/marketing/portfolio/field-icons.ts", { ICONS: "FIELD_ICONS" }],
];
const area = process.argv[2] ?? "all";
for (const [from, names, to, rename] of TABLES) {
  const file = join(SRC, from), target = join(SRC, to);
  if (!inArea(file, area)) continue;
  if (existsSync(target)) { console.log("already there:", to); continue; }
  const edit = new FileEdit(file);
  const { sf, text } = edit;
  const moved = [], need = new Set();
  for (const name of names) {
    const st = sf.statements.find((s) => ts.isVariableStatement(s) && s.declarationList.declarations[0].name.getText(sf) === name);
    if (!st) throw new Error(`${from}: no const ${name}`);
    const start = st.getFullStart(), comments = ts.getLeadingCommentRanges(text, start) ?? [];
    const last = comments.at(-1);
    const begin = last && !/\n\s*\n/.test(text.slice(last.end, st.getStart(sf))) ? last.pos : st.getStart(sf);
    visit(st, (n) => { if (ts.isIdentifier(n) && !(ts.isPropertyAssignment(n.parent) && n.parent.name === n) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n)) need.add(n.text); });
    let body = text.slice(begin, st.getEnd());
    if (!st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) body = body.replace(/(^|\n)const /, "$1export const ");
    if (rename[name]) body = body.replace(`const ${name}`, `const ${rename[name]}`);
    moved.push({ name, body, exported: st.modifiers?.length > 0, st });
    edit.range(begin, st.getEnd() + (/^\n*/.exec(text.slice(st.getEnd()))[0].length), "");
  }
  // The imports the tables need, and those the old file no longer uses.
  const usedOutside = (name) => { let used = false; visit(sf, (n) => { if (!ts.isIdentifier(n) || n.text !== name) return; let p = n; while (p && !ts.isImportDeclaration(p) && !moved.some((m) => m.st === p)) p = p.parent; if (!p) used = true; }); return used; };
  const imports = new Map();
  const rebase = (m) => m.startsWith(".") ? (() => { const r = relative(dirname(target), join(dirname(file), m)); return r.startsWith(".") ? r : `./${r}`; })() : m;
  const extraTypes = [];
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !st.importClause?.namedBindings?.elements) continue;
    for (const e of st.importClause.namedBindings.elements) {
      if (!need.has(e.name.text)) continue;
      const module = st.moduleSpecifier.text, typeOnly = st.importClause.isTypeOnly || e.isTypeOnly;
      const entry = imports.get(module) ?? imports.set(module, []).get(module);
      entry.push({ text: e.getText(sf).replace(/^type\s+/, ""), typeOnly });
      if (!usedOutside(e.name.text)) edit.unuse(module, e.name.text);
    }
  }
  // Local types the table needs stay where they are and are imported back.
  for (const st of sf.statements) if ((ts.isTypeAliasDeclaration(st) || ts.isInterfaceDeclaration(st)) && need.has(st.name.text)) extraTypes.push(st.name.text);
  const lines = [...imports].sort((a, b) => Number(a[0].startsWith(".")) - Number(b[0].startsWith("."))).map(([m, list], i, all) => (m.startsWith(".") && i > 0 && !all[i - 1][0].startsWith(".") ? "\n" : "") + ( list.every((x) => x.typeOnly)
    ? `import type { ${list.map((x) => x.text).join(", ")} } from "${rebase(m)}";`
    : `import { ${list.map((x) => (x.typeOnly ? `type ${x.text}` : x.text)).join(", ")} } from "${rebase(m)}";`));
  if (extraTypes.length) lines.push(`import type { ${extraTypes.join(", ")} } from "${rebase("./" + from.split("/").pop().replace(/\.tsx?$/, ""))}";`);
  writeFileSync(target, `${lines.join("\n")}\n\n${moved.map((m) => m.body).join("\n\n")}\n`);
  const back = rebaseTo(file, target);
  for (const { name, exported } of moved) {
    const now = rename[name] ?? name;
    if (usedOutside(name) || !exported) {
      edit.use(back, now);
      if (now !== name) visit(sf, (n) => { if (ts.isIdentifier(n) && n.text === name && !moved.some((m) => m.st.pos <= n.pos && n.end <= m.st.end) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n)) edit.replace(n, now); });
    }
  }
  edit.apply();
  // Whoever imported an exported table from the old file takes it from the new one.
  for (const { name, exported } of moved) {
    if (!exported) continue;
    for (const other of walk(SRC)) {
      if (other === file || other === target) continue;
      const e = new FileEdit(other);
      const st = e.sf.statements.find((s) => ts.isImportDeclaration(s) && s.importClause?.namedBindings?.elements?.some((x) => x.name.text === name) && points(other, s.moduleSpecifier.text, file));
      if (!st) continue;
      e.unuse(st.moduleSpecifier.text, name);
      e.use(rebaseTo(other, target), name);
      e.apply();
      console.log(`   ${rel(other)}: ${name}`);
    }
  }
  console.log(`${from} → ${to}: ${moved.map((m) => m.name).join(", ")}`);
}
function points(from, spec, file) {
  const base = spec.startsWith("@/") ? join(SRC, spec.slice(2)) : spec.startsWith(".") ? join(dirname(from), spec) : "";
  return [`${base}.ts`, `${base}.tsx`].includes(file);
}
function rebaseTo(from, to) {
  const inSame = dirname(from) === dirname(to);
  const base = to.replace(/\.ts$/, "");
  return inSame ? `./${relative(dirname(from), base)}` : `@/${relative(SRC, base)}`;
}
