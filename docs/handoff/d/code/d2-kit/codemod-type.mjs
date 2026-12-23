// D2.3, the type overrides: drops tracking-*, leading-* and font weights that repeat what the type role in the same class
// list already sets (tokens.json: text.<role>). Nothing changes on screen: a role's size class sets the same three values.
//   REPO=<copy> node codemod-type.mjs <area|all> [--dry]
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { areaOf, inArea, isTest, lineOf, rel, REPO, SRC, ts, visit, walk } from "./lib.mjs";
import { FileEdit } from "./edits.mjs";
const area = process.argv[2] ?? "all", dry = process.argv.includes("--dry");
const tokens = JSON.parse(readFileSync(join(REPO, "packages/tokens/tokens.json"), "utf8"));
const val = (g) => Object.fromEntries(Object.entries(g).filter(([k]) => !k.startsWith("$")).map(([k, v]) => [k, v.$value]));
const roles = val(tokens.text), leading = val(tokens.leading), weight = val(tokens.font.weight);
const split = (c) => { const i = c.lastIndexOf(":"); return i < 0 ? ["", c] : [c.slice(0, i), c.slice(i + 1)]; };
const same = (role, name) => {
  const r = roles[role];
  if (name.startsWith("tracking-")) return r.letterSpacing === `{tracking.${name.slice(9)}}`;
  if (name.startsWith("leading-")) return r.lineHeight === leading[name.slice(8)];
  return r.fontWeight === weight[name.slice(5)];
};
const OVERRIDE = /^(tracking-[a-z]+|leading-[a-z]+|font-(regular|medium|semibold|bold|extrabold))$/;
let n = 0; const files = new Map();
for (const file of walk(SRC)) {
  if (isTest(file) || !inArea(file, area) || areaOf(file) === "creator" || areaOf(file) === "previews" || areaOf(file) === "legal") continue;
  const edit = new FileEdit(file), { sf } = edit;
  visit(sf, (node) => {
    if (!ts.isStringLiteral(node) && !ts.isNoSubstitutionTemplateLiteral(node)) return;
    const classes = node.text.split(/\s+/).filter(Boolean);
    const base = {};
    for (const c of classes) { const [v, name] = split(c); if (name.startsWith("text-") && roles[name.slice(5)]) base[v] = name.slice(5); }
    if (base[""] === undefined) return; // no role for every width in this list
    const drop = classes.filter((c) => { const [v, name] = split(c); if (!OVERRIDE.test(name)) return false; const applies = v === "" ? Object.values(base) : [base[v] ?? base[""]]; return applies.every((role) => same(role, name)); })
      // A prefixed override may undo an unprefixed one that stays (`font-medium … motion-reduce:font-regular`): then it stays too.
      .filter((c, _, all) => { const [v, name] = split(c); const kind = name.split("-")[0]; return v === "" ? !classes.some((o) => split(o)[0] !== "" && split(o)[1].split("-")[0] === kind && OVERRIDE.test(split(o)[1]) && !all.includes(o)) : !classes.some((o) => split(o)[0] === "" && OVERRIDE.test(split(o)[1]) && split(o)[1].split("-")[0] === kind && !all.includes(o)); });
    if (!drop.length) return;
    const quote = node.getText(sf)[0];
    edit.replace(node, `${quote}${classes.filter((c) => !drop.includes(c)).join(" ")}${quote}`);
    n += drop.length; files.set(file, (files.get(file) ?? 0) + drop.length);
  });
  edit.apply({ write: !dry });
}
console.log(`dropped ${n} redundant overrides in ${files.size} files`);
for (const [f, k] of files) console.log(`  ${rel(f)} ${k}`);
