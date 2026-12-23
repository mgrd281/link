import { areaOf, isTest, lineOf, parse, registry, rel, SRC, ts, visit, walk } from "./lib.mjs";
import { writeFileSync } from "node:fs";
const reg = registry();
const rows = [];
for (const file of walk(SRC)) {
  const { sf, text } = parse(file);
  if (!text.includes("lucide-react")) continue;
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || st.moduleSpecifier.text !== "lucide-react") continue;
    const typeOnly = st.importClause.isTypeOnly;
    for (const s of st.importClause.namedBindings.elements) {
      const name = (s.propertyName ?? s.name).text;
      const local = s.name.text;
      const uses = [];
      visit(sf, (n) => { if (ts.isIdentifier(n) && n.text === local && !ts.isImportSpecifier(n.parent) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) && !(ts.isPropertyAssignment(n.parent) && n.parent.name === n)) uses.push([lineOf(sf, n), n.parent.getText(sf).replace(/\s+/g, " ").slice(0, 110)]); });
      rows.push({ file: rel(file), area: areaOf(file), test: isTest(file), name, local, type: typeOnly || s.isTypeOnly, meanings: reg.byGlyph.get(name) ?? null, uses });
    }
  }
}
writeFileSync(new URL("../../data/d2-kit/icons.json", import.meta.url), JSON.stringify(rows, null, 1));
const value = rows.filter((r) => !r.type && !r.test);
const files = new Set(value.map((r) => r.file));
console.log("files importing glyph values:", files.size, "type-only:", new Set(rows.filter((r) => r.type).map((r) => r.file)).size);
const byArea = {};
for (const r of value) { const a = (byArea[r.area] ??= { files: new Set(), glyphs: 0, inReg: 0, notIn: 0 }); a.files.add(r.file); a.glyphs++; r.meanings ? a.inReg++ : a.notIn++; }
for (const [k, v] of Object.entries(byArea)) console.log(k.padEnd(12), "files", v.files.size, "imports", v.glyphs, "in registry", v.inReg, "not", v.notIn);
const out = new Map();
for (const r of value.filter((r) => !r.meanings)) out.set(r.name, [...(out.get(r.name) ?? []), r]);
console.log("\nNOT IN REGISTRY", out.size);
for (const [name, list] of [...out].sort((a, b) => b[1].length - a[1].length)) console.log(name.padEnd(22), list.length, list.map((r) => `${r.area}:${r.file.split("/").pop()}:${r.uses.map((u) => u[0]).join("/")}`).join("  ").slice(0, 330));
