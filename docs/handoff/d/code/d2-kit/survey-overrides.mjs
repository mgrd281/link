// Type overrides beside a type role: tracking-*, leading-* and font weights in the same static class list as text-<role>.
// "redundant": the override repeats what the role already sets (tokens.json), so removing it changes nothing on screen.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { areaOf, isTest, lineOf, parse, rel, REPO, SRC, strings, ts, visit, walk } from "./lib.mjs";
import { writeFileSync } from "node:fs";
const tokens = JSON.parse(readFileSync(join(REPO, "packages/tokens/tokens.json"), "utf8"));
const roles = Object.fromEntries(Object.entries(tokens.text).filter(([k]) => !k.startsWith("$")).map(([k, v]) => [k, v.$value]));
const val = (group) => Object.fromEntries(Object.entries(tokens[group]).filter(([k]) => !k.startsWith("$")).map(([k, v]) => [k, v.$value]));
const leading = val("leading");
const weight = Object.fromEntries(Object.entries(tokens.font.weight ?? {}).filter(([k]) => !k.startsWith("$")).map(([k, v]) => [k, v.$value]));
if (process.argv[2] === "roles") { console.log(roles, leading, weight, val("tracking")); process.exit(); }
const split = (c) => { const i = c.lastIndexOf(":"); return i < 0 ? ["", c] : [c.slice(0, i), c.slice(i + 1)]; };
const rows = [];
// one class list = one string literal, or one cn()/className expression taken whole
for (const file of walk(SRC)) {
  if (isTest(file)) continue;
  const { sf } = parse(file);
  const seen = new Set();
  visit(sf, (n) => {
    if (!(ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n))) return;
    const cls = n.text.split(/\s+/).filter(Boolean);
    const overrides = cls.filter((c) => /(^|:)(tracking|leading)-[a-z]/.test(c) || /(^|:)font-(regular|medium|semibold|bold|extrabold)$/.test(c));
    if (!overrides.length) return;
    const texts = cls.filter((c) => /(^|:)text-/.test(c) && roles[split(c)[1].slice(5)]);
    const base = {};
    for (const t of texts) base[split(t)[0]] = split(t)[1].slice(5);
    const list = overrides.map((o) => {
      const [variant, name] = split(o);
      // the roles that hold wherever this override applies: its own variant's and, for an unprefixed one, every role in the list
      const applies = variant === "" ? Object.values(base) : [base[variant] ?? base[""]].filter(Boolean);
      const same = (role) => {
        const r = roles[role];
        if (name.startsWith("tracking-")) return r.letterSpacing === `{tracking.${name.slice(9)}}`;
        if (name.startsWith("leading-")) return r.lineHeight === leading[name.slice(8)];
        return r.fontWeight === weight[name.slice(5)];
      };
      const kind = applies.length === 0 ? "no role here" : applies.every(same) ? "redundant" : applies.some(same) ? "partly" : "changes";
      return { override: o, kind, roles: applies };
    });
    rows.push({ file: rel(file), line: lineOf(sf, n), area: areaOf(file), cls: n.text, list });
  });
}
writeFileSync(new URL("../../data/d2-kit/overrides.json", import.meta.url), JSON.stringify(rows, null, 1));
const tally = {};
for (const r of rows) for (const o of r.list) { const k = `${o.kind.padEnd(13)} ${o.override.padEnd(26)} on ${o.roles.join("+") || "-"}`; (tally[k] ??= {})[r.area] = ((tally[k] ??= {})[r.area] ?? 0) + 1; }
const total = (v) => Object.values(v).reduce((a, b) => a + b, 0);
for (const [k, v] of Object.entries(tally).sort((a, b) => a[0].split(" ")[0].localeCompare(b[0].split(" ")[0]) || total(b[1]) - total(a[1]))) console.log(String(total(v)).padStart(4), k, JSON.stringify(v));
