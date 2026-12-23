// Glyphs that only the kit's DIRECTIONAL and MEDIA_TRANSPORT sets name: every route loads them, nobody draws them.
import { readFileSync } from "node:fs"; import { gzipSync } from "node:zlib"; import { join } from "node:path";
import { isTest, parse, rel, REPO, ts, visit, walk } from "./lib.mjs";
const chunkFile = process.argv[2];
const file = join(REPO, "packages/ui/src/icons.ts"), reg = parse(file);
const sets = {}, inIcons = new Set();
visit(reg.sf, (n) => {
  if (!ts.isVariableDeclaration(n)) return; const name = n.name.getText(reg.sf);
  if (["DIRECTIONAL", "MEDIA_TRANSPORT"].includes(name)) visit(n, (x) => { if (ts.isArrayLiteralExpression(x)) sets[name] = x.elements.map((e) => e.getText(reg.sf)); });
  if (name === "icons") visit(n, (x) => { if (ts.isPropertyAssignment(x)) inIcons.add(x.initializer.getText(reg.sf)); });
});
const used = new Set();
for (const root of ["apps/web/src", "packages/ui/src"]) for (const f of walk(join(REPO, root))) {
  if (f === file || isTest(f)) continue;
  for (const st of parse(f).sf.statements) if ((ts.isImportDeclaration(st) || ts.isExportDeclaration(st)) && st.moduleSpecifier?.text === "lucide-react") for (const e of (st.importClause?.namedBindings?.elements ?? st.exportClause?.elements ?? [])) used.add((e.propertyName ?? e.name).text.replace(/^Lucide|Icon$/g, ""));
}
const strip = (n) => n.replace(/Icon$/, "");
const all = [...new Set([...sets.DIRECTIONAL, ...sets.MEDIA_TRANSPORT])];
const dead = all.filter((g) => !inIcons.has(g) && !used.has(strip(g)));
console.log(`${sets.DIRECTIONAL.length} directional + ${sets.MEDIA_TRANSPORT.length} media; drawn by nobody: ${dead.length}\n${dead.join(" ")}`);
console.log("kept:", sets.DIRECTIONAL.filter((g) => !dead.includes(g)).join(" "));
if (chunkFile) {
  const s = readFileSync(chunkFile, "utf8"); let t = s; const kebab = (n) => n.replace(/([a-z])([A-Z0-9])/g, "$1-$2").toLowerCase().replace(/icon$/, "").replace(/-$/, "");
  let n = 0; const miss = [];
  for (const g of [...dead, ...process.argv.slice(3)]) { const m = new RegExp(`let (\\w+)=\\{name:"${kebab(g)}",size:24,node:\\[.*?\\]\\};\\1\\.node;let \\w+=\\(0,\\w+\\.f\\)\\(\\1\\);e\\.s\\(\\["f",0,\\w+\\],\\d+\\);`).exec(t); if (m) { t = t.slice(0, m.index) + t.slice(m.index + m[0].length); n++; } else miss.push(kebab(g)); }
  console.log(`chunk ${gzipSync(s).length} B gzip, without ${n} of them ${gzipSync(t).length} B: ${gzipSync(s).length - gzipSync(t).length} B less; not found: ${miss.join(" ")}`);
}
