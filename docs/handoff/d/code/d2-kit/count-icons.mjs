// Direct lucide-react value imports by area: files, names, distinct glyphs, and how many are registry meanings. REPO=<tree> node count-icons.mjs
import { areaOf, isTest, parse, registry, SRC, ts, walk } from "./lib.mjs";
import { TABLE_FILE } from "./icon-meanings.mjs";
const reg = registry(), by = {}, all = new Set(); let files = 0, names = 0;
for (const f of walk(SRC)) {
  if (isTest(f)) continue;
  for (const st of parse(f).sf.statements) {
    if (!(ts.isImportDeclaration(st) || ts.isExportDeclaration(st)) || st.moduleSpecifier?.text !== "lucide-react" || st.importClause?.isTypeOnly) continue;
    const el = (st.importClause?.namedBindings?.elements ?? st.exportClause?.elements ?? []).filter((e) => !e.isTypeOnly && (e.propertyName ?? e.name).text !== "LucideIcon");
    if (!el.length) continue;
    const a = (by[areaOf(f)] ??= { files: 0, imports: 0, tables: 0, inRegistry: 0 }); a.files++; files++; a.imports += el.length; names += el.length; if (TABLE_FILE.test(f)) a.tables++;
    for (const e of el) { const g = (e.propertyName ?? e.name).text; all.add(g); if (reg.byGlyph.has(g)) a.inRegistry++; }
  }
}
console.table(by); console.log(files, "files,", names, "imports,", all.size, "glyphs,", [...all].filter((g) => reg.byGlyph.has(g)).length, "of them in the registry");
