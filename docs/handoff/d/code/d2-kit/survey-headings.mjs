// Every heading (h1–h4) with its classes, the wrapper it sits in and what else that wrapper holds.
import { areaOf, isTest, lineOf, parse, rel, SRC, strings, ts, visit, walk } from "./lib.mjs";
import { writeFileSync } from "node:fs";
const rows = [];
const classOf = (sf, opening) => {
  const a = opening.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText(sf) === "className");
  return a?.initializer ? strings(a.initializer).join(" ").split(/\s+/).filter(Boolean).join(" ") : "";
};
for (const file of walk(SRC)) {
  if (isTest(file) || !file.endsWith("x")) continue;
  const { sf } = parse(file);
  visit(sf, (n) => {
    if (!(ts.isJsxElement(n) && /^(h[1-4]|legend|Heading|Title)$/.test(n.openingElement.tagName.getText(sf)))) return;
    const parent = ts.isJsxElement(n.parent) ? n.parent : null;
    const siblings = parent ? parent.children.filter((c) => c !== n && !(ts.isJsxText(c) && !c.text.trim())).map((c) => (ts.isJsxElement(c) ? c.openingElement.tagName.getText(sf) : ts.isJsxSelfClosingElement(c) ? c.tagName.getText(sf) : "{}")) : [];
    rows.push({ file: rel(file), line: lineOf(sf, n), area: areaOf(file), tag: n.openingElement.tagName.getText(sf), cls: classOf(sf, n.openingElement), parent: parent ? `${parent.openingElement.tagName.getText(sf)}.${classOf(sf, parent.openingElement)}` : null, siblings });
  });
}
writeFileSync(new URL("../../data/d2-kit/headings.json", import.meta.url), JSON.stringify(rows, null, 1));
const areas = {};
for (const r of rows) (areas[r.area] ??= []).push(r);
for (const [a, list] of Object.entries(areas)) {
  if (process.argv[2] && process.argv[2] !== a) continue;
  console.log(`\n## ${a} ${list.length}`);
  for (const r of list) console.log(`${r.file.replace("apps/web/src/", "")}:${r.line} <${r.tag}> ${r.cls} | ${(r.parent ?? "-").slice(0, 90)} | ${r.siblings.join(",").slice(0, 60)}`);
}
