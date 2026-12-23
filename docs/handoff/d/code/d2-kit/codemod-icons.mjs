// D2.4: `import { Plus } from "lucide-react"` + `icon={Plus}` → `icon={icons.add}` (the registry) or `icon={upIcon}`
// (packages/ui/src/glyphs.ts). Same glyph, same markup, except for the duplicates in REPLACE, which are listed.
//   REPO=<copy> node codemod-icons.mjs <area|all> [--dry]
import { areaOf, inArea, isTest, lineOf, parse, registry, rel, SRC, ts, visit, walk } from "./lib.mjs";
import { FileEdit } from "./edits.mjs";
import { GLYPHS, LEAVE, REPLACE, TABLE_FILE } from "./icon-meanings.mjs";

const area = process.argv[2] ?? "all", dry = process.argv.includes("--dry");
const reg = registry();
const byGlyph = new Map(Object.entries(GLYPHS).map(([name, [glyph]]) => [glyph, name]));
const target = (glyph) => REPLACE[glyph] ?? (reg.byGlyph.has(glyph) ? `icons.${reg.byGlyph.get(glyph)[0]}` : byGlyph.get(glyph));
const left = [], changed = [], swaps = [], renamed = [];
for (const file of walk(SRC)) {
  if (isTest(file) || LEAVE.test(file) || TABLE_FILE.test(file)) continue;
  if (!inArea(file, area)) continue;
  const edit = new FileEdit(file);
  const { sf } = edit;
  const st = sf.statements.find((s) => ts.isImportDeclaration(s) && s.moduleSpecifier.text === "lucide-react");
  if (!st || st.importClause.isTypeOnly) continue;
  let touched = 0;
  // A name of its own that the kit's would collide with (directions/shared/motion.tsx: a function `icons`): renamed.
  const own = new Set();
  visit(sf, (n) => { if (ts.isIdentifier(n) && n.text === "icons" && (ts.isVariableDeclaration(n.parent) || ts.isParameter(n.parent) || ts.isBindingElement(n.parent) || ts.isFunctionDeclaration(n.parent)) && n.parent.name === n) own.add(n); });
  if (own.size) visit(sf, (n) => {
    if (!ts.isIdentifier(n) || n.text !== "icons" || ts.isJsxAttribute(n.parent) || (ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) || (ts.isPropertySignature(n.parent) && n.parent.name === n)) return;
    edit.replace(n, "glyphsFor"); renamed.push(`${rel(file)}:${lineOf(sf, n)}`);
  });
  for (const spec of st.importClause.namedBindings.elements) {
    if (spec.isTypeOnly) continue;
    const glyph = (spec.propertyName ?? spec.name).text, local = spec.name.text;
    const to = target(glyph);
    if (!to) { left.push(`${rel(file)}: ${glyph}: no meaning yet`); continue; }
    const uses = [];
    let blocked;
    visit(sf, (n) => {
      if (!ts.isIdentifier(n) || n.text !== local || n.parent === spec) return;
      const p = n.parent;
      if (ts.isPropertyAccessExpression(p) && p.name === n) return;
      if ((ts.isPropertyAssignment(p) || ts.isPropertySignature(p) || ts.isJsxAttribute(p) || ts.isMethodDeclaration(p)) && p.name === n) return;
      if (ts.isJsxOpeningElement(p) || ts.isJsxSelfClosingElement(p) || ts.isJsxClosingElement(p)) { blocked = `drawn as <${local}> at ${lineOf(sf, n)}`; return; }
      if ((ts.isVariableDeclaration(p) || ts.isParameter(p) || ts.isFunctionDeclaration(p) || ts.isBindingElement(p) || ts.isTypeAliasDeclaration(p) || ts.isInterfaceDeclaration(p)) && p.name === n) { blocked = `another "${local}" is declared at ${lineOf(sf, n)}`; return; }
      if (ts.isTypeReferenceNode(p)) { return; }
      uses.push(n);
    });
    if (blocked) { left.push(`${rel(file)}: ${glyph}: ${blocked}`); continue; }
    const [root] = to.split(".");
    for (const n of uses) {
      // `export { Plus };` in the old editor's parts: nobody imports it (directions/editor/ui.tsx).
      if (ts.isExportSpecifier(n.parent)) {
        const statement = n.parent.parent.parent;
        if (n.parent.parent.elements.length !== 1) throw new Error(`${rel(file)}: an export of ${local} among others`);
        edit.range(statement.getFullStart(), statement.getEnd(), "");
        continue;
      }
      if (ts.isShorthandPropertyAssignment(n.parent)) edit.replace(n, `${local}: ${to}`);
      else edit.replace(n, to);
      if (REPLACE[glyph]) swaps.push(`${rel(file)}:${lineOf(sf, n)} ${glyph} → ${to}`);
    }
    edit.unuse("lucide-react", local);
    edit.use("@linkyo/ui", root);
    touched++;
  }
  if (!touched) continue;
  edit.apply({ write: !dry });
  changed.push(`${rel(file)} ${touched}`);
}
console.log(`changed ${changed.length} files, ${changed.reduce((n, c) => n + Number(c.split(" ").pop()), 0)} imports`);
console.log(`\nglyph changes on screen (${swaps.length}):`); for (const s of swaps) console.log("  " + s);
console.log(`\nleft for a hand (${left.length}):`); for (const l of left) console.log("  " + l);
console.log(`\nown "icons" renamed to "glyphsFor" (${renamed.length}): ${renamed.join(" ")}`);
