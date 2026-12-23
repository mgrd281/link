// After the codemods: drops every named import that nothing in the file uses any more (changed files only).
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { REPO, ts, visit } from "./lib.mjs";
import { FileEdit } from "./edits.mjs";
const files = execFileSync("git", ["-C", REPO, "status", "--porcelain", "-uall"], { encoding: "utf8" }).split("\n").filter((l) => /^( M|\?\?|M |A ).*\.tsx?$/.test(l)).map((l) => join(REPO, l.slice(3).replace(/^"|"$/g, "")));
let n = 0;
for (const file of files) {
  const edit = new FileEdit(file), { sf } = edit;
  const used = new Set();
  visit(sf, (node) => { if (ts.isIdentifier(node) && !ts.isImportSpecifier(node.parent) && !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) && !(ts.isJsxAttribute(node.parent) && node.parent.name === node) && !(ts.isPropertyAssignment(node.parent) && node.parent.name === node)) used.add(node.text); });
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !st.importClause?.namedBindings?.elements) continue;
    for (const e of st.importClause.namedBindings.elements) if (!used.has(e.name.text)) { edit.unuse(st.moduleSpecifier.text, e.name.text); n++; }
  }
  edit.apply();
}
console.log(`unused imports dropped: ${n} in ${files.length} changed files`);
