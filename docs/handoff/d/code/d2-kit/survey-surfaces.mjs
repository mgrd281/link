// Every element drawn as a box: a radius of card size plus a frame or a fill, with its tag, area and classes.
import { areaOf, isTest, lineOf, parse, rel, SRC, strings, ts, visit, walk } from "./lib.mjs";
import { writeFileSync } from "node:fs";
const RADIUS = /^(?:[a-z-]+:)*rounded(?:-(?:t|b|s|e))?-(lg|xl|2xl|3xl|card|panel|sheet|md|control)$/;
const FILL = /^bg-(surface|surface-elevated|canvas|canvas-muted|selected|tinted|tint-teal|primary|success-subtle|warning-subtle|danger-subtle|info-subtle|hover)(\/\S+)?$/;
const FRAME = /^border-(line|line-strong|line-input|transparent|primary|danger-strong|success-strong|warning-strong|dashed)$/;
const rows = [];
for (const file of walk(SRC)) {
  if (isTest(file) || !file.endsWith("x")) continue;
  const { sf } = parse(file);
  visit(sf, (n) => {
    if (!ts.isJsxAttribute(n) || !/^(className|panelClassName)$/.test(n.name.getText(sf)) || !n.initializer) return;
    const el = n.parent.parent;
    const tag = el.tagName.getText(sf);
    const lits = strings(n.initializer);
    const cls = lits.flatMap((s) => s.split(/\s+/)).filter(Boolean);
    const radius = cls.filter((c) => RADIUS.test(c));
    const fill = cls.filter((c) => FILL.test(c));
    const frame = cls.includes("border") ? cls.filter((c) => FRAME.test(c)) : [];
    if (!radius.length || (!fill.length && !cls.includes("border"))) return;
    const pad = cls.filter((c) => /^(?:[a-z-]+:)*p[xytbse]?-\d/.test(c));
    rows.push({ file: rel(file), line: lineOf(sf, el), area: areaOf(file), tag, radius, fill, frame, border: cls.includes("border"), pad, cls: cls.join(" "), dynamic: !ts.isStringLiteral(n.initializer) });
  });
}
writeFileSync(new URL("../../data/d2-kit/surfaces.json", import.meta.url), JSON.stringify(rows, null, 1));
console.log("boxes", rows.length);
const cards = rows.filter((r) => /^(rounded-(lg|xl|2xl|card|panel))$/.test(r.radius.find((x) => !x.includes(":")) ?? "") );
console.log("with card/panel radius", cards.length);
const tally = {};
for (const r of cards) { const k = `${r.radius.join("+")} | ${r.border ? "border " + r.frame.join("+") : "no frame"} | ${r.fill.join("+") || "no fill"} | ${r.pad.join(" ")}`; (tally[k] ??= {}); tally[k][r.area] = (tally[k][r.area] ?? 0) + 1; }
for (const [k, v] of Object.entries(tally).sort((a, b) => Object.values(b[1]).reduce((x, y) => x + y) - Object.values(a[1]).reduce((x, y) => x + y))) console.log(String(Object.values(v).reduce((x, y) => x + y)).padStart(4), k, JSON.stringify(v));
