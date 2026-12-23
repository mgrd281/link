// Members of the kit's `icons` object nobody reads: each costs every route 100 to 200 B gzip.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isTest, parse, rel, REPO, ts, visit, walk } from "./lib.mjs";
const reg = parse(join(REPO, "packages/ui/src/icons.ts"));
const keys = new Map();
visit(reg.sf, (n) => { if (ts.isVariableDeclaration(n) && n.name.getText(reg.sf) === "icons") { let o = n.initializer; while (o && !ts.isObjectLiteralExpression(o)) o = o.expression; for (const p of o.properties) keys.set((p.name ?? p).getText(reg.sf), (p.initializer ?? p.name).getText(reg.sf)); } });
const used = new Map(), dynamic = [];
for (const root of ["apps/web/src", "packages/ui/src", "apps/web/e2e", "packages/ui/test"]) for (const f of walk(join(REPO, root))) {
  const { sf } = parse(f);
  visit(sf, (n) => {
    if (ts.isPropertyAccessExpression(n) && n.expression.getText(sf) === "icons" && keys.has(n.name.text)) (used.get(n.name.text) ?? used.set(n.name.text, new Set()).get(n.name.text)).add(rel(f));
    if (ts.isElementAccessExpression(n) && n.expression.getText(sf) === "icons") dynamic.push(`${rel(f)}: ${n.getText(sf)}`);
    if (ts.isIdentifier(n) && n.text === "icons" && !ts.isPropertyAccessExpression(n.parent) && !ts.isImportSpecifier(n.parent)) dynamic.push(`${rel(f)}: ${n.parent.getText(sf).slice(0, 80).replace(/\s+/g, " ")}`);
  });
}
const product = (k) => [...(used.get(k) ?? [])].filter((f) => !/\/(test|e2e)\/|\.test\.|\.spec\.|design-system/.test(f));
console.log(keys.size, "meanings,", new Set(keys.values()).size, "glyphs");
console.log("read by no product file:", [...keys.keys()].filter((k) => !product(k).length).map((k) => `${k}(${keys.get(k)})${used.has(k) ? " only in " + [...used.get(k)].map((f) => f.split("/").pop()) : ""}`).join(", "));
console.log("the object as a whole:", dynamic.join("\n  "));
