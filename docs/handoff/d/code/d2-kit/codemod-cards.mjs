// D2.3, the surfaces: `<section className="grid gap-3 rounded-lg border border-line bg-surface p-4 lg:p-6">` →
// `<Card as="section" size="sm" className="grid gap-3 lg:p-6">`. The same picture: `Card` puts the same classes back
// (rounded-card = rounded-lg = 20 px, rounded-panel = rounded-xl = 28 px, tokens.json), plus `text-fg`, which is checked.
//   REPO=<copy> node codemod-cards.mjs <area|all> [--dry]
import { areaOf, inArea, isTest, lineOf, rel, SRC, ts, visit, walk } from "./lib.mjs";
import { FileEdit } from "./edits.mjs";
import { handBuiltCard } from "./config/eslint/rules/no-hand-built-card.js";
import { KEEP } from "./hand-built-cards.mjs";

const area = process.argv[2] ?? "all", dry = process.argv.includes("--dry");
const PLAIN = new Set(["div", "section", "article", "aside", "figure", "header", "footer", "ul", "ol", "li", "dl", "p"]);
const COLOR = /^text-(fg(-\w+)?|primary-fg|selected-fg|on-\w+|paper|ink|link|danger\S*|success\S*|warning\S*|creator\S*|\w+-strong)$/;
const done = [], hand = [], kept = {}, proof = [];

/** Splits a hand-built card's classes into the Card props and what stays. */
export function toCard(classes) {
  const tone = handBuiltCard(classes);
  if (!tone) return null;
  const radius = classes.find((c) => /^rounded-(lg|xl|card|panel)$/.test(c));
  const large = /xl|panel/.test(radius);
  const drop = new Set([radius, "border"]);
  if (tone === "surface") { drop.add("bg-surface"); drop.add("border-line"); }
  if (tone === "elevated") { drop.add("bg-surface-elevated"); drop.add("border-line"); }
  if (tone === "muted") drop.add("bg-canvas-muted");
  if (tone === "empty") { drop.add("border-dashed"); drop.add("border-line-strong"); }
  const pad = classes.find((c) => /^p-\d+$/.test(c));
  let size, extra = [];
  if (large) {
    if (pad === "p-6") { size = "lg"; drop.add(pad); }
    else if (pad) size = "lg"; // the padding stays and wins over the size's own (tailwind-merge)
    else { size = "none"; extra = ["rounded-panel"]; }
  } else {
    size = { "p-4": "sm", "p-5": "md" }[pad];
    if (size) drop.add(pad); else size = "none";
  }
  return { tone, size, rest: [...extra, ...classes.filter((c) => !drop.has(c))] };
}

for (const file of walk(SRC)) {
  if (isTest(file) || !file.endsWith("x") || !inArea(file, area)) continue;
  const edit = new FileEdit(file), { sf } = edit;
  const path = rel(file).replace("apps/web/src/", "");
  let changed = 0;
  visit(sf, (n) => {
    if (!ts.isJsxOpeningElement(n) && !ts.isJsxSelfClosingElement(n)) return;
    const attr = n.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText(sf) === "className");
    if (!attr?.initializer) return;
    // The class list: a plain string, or the first string of a cn(...) whose other parts touch none of the card's classes.
    let literal = attr.initializer, others = "";
    if (ts.isJsxExpression(literal)) {
      const call = literal.expression;
      if (call && ts.isCallExpression(call) && call.expression.getText(sf) === "cn" && ts.isStringLiteral(call.arguments[0])) { literal = call.arguments[0]; others = call.arguments.slice(1).map((a) => a.getText(sf)).join(" "); }
      else return void maybe(n, attr);
    }
    const tag = n.tagName.getText(sf), where = `${path}:${lineOf(sf, n)}`;
    const classes = literal.text.split(/\s+/).filter(Boolean);
    const card = toCard(classes);
    if (!card) return void maybe(n, attr);
    const reason = KEEP.find((k) => k.match(path, tag, classes));
    if (reason) { (kept[reason.why] ??= []).push(where); return; }
    if (/rounded|border|bg-(surface|canvas)|(^|["\s])p[xy]?-\d/.test(others)) { hand.push(`${where} <${tag}> card classes in more than one place: ${others.replace(/\s+/g, " ").slice(0, 110)}`); return; }
    if (!PLAIN.has(tag)) { hand.push(`${where} <${tag}> is a control or needs asChild (${card.tone}/${card.size})`); return; }
    if (n.attributes.properties.some((p) => ts.isJsxAttribute(p) && p.name.getText(sf) === "ref")) { hand.push(`${where} <${tag}> has a ref: check its type`); return; }
    // Card sets text-fg: the same as today unless a parent in this file colours its text; then the card says that colour itself.
    if (!classes.some((c) => COLOR.test(c))) {
      for (let p = n.parent; p; p = p.parent) {
        const open = ts.isJsxElement(p) && p.openingElement !== n ? p.openingElement : null;
        const cls = open?.attributes.properties.find((x) => ts.isJsxAttribute(x) && x.name.getText(sf) === "className")?.initializer?.getText(sf) ?? "";
        const colour = cls.split(/["'`\s]+/).find((c) => COLOR.test(c) && c !== "text-fg");
        if (colour) { card.rest.push(colour); card.inherited = colour; break; }
      }
    }
    // On the tag's line, or each on its own line where the element writes its attributes that way.
    const gap = edit.text.slice(n.tagName.getEnd(), n.attributes.properties[0].getStart(sf));
    const lead = gap.includes("\n") ? gap : " ";
    const props = [tag === "div" ? "" : `${lead}as="${tag}"`, card.tone === "surface" ? "" : `${lead}tone="${card.tone}"`, card.size === "md" ? "" : `${lead}size="${card.size}"`].join("");
    edit.replace(n.tagName, `Card${props}`);
    if (ts.isJsxOpeningElement(n)) edit.replace(n.parent.closingElement.tagName, "Card");
    if (card.rest.length) edit.replace(literal, `"${card.rest.join(" ")}"`);
    else if (ts.isJsxExpression(attr.initializer)) edit.replace(literal, '""');
    else edit.range(attr.getFullStart(), attr.getEnd(), "");
    // `role="list"` on a `ul` needed the lint rule switched off on the line above; on `Card` that switch is unused (an error), its reason stays.
    const above = /eslint-disable-next-line jsx-a11y\/no-redundant-roles -- (?=[^\n]*\n\s*$)/.exec(edit.text.slice(0, n.getStart(sf)));
    if (above) edit.range(above.index, above.index + above[0].length, 'role="list": ');
    edit.use("@linkyo/ui", "Card");
    changed++;
    proof.push({ where, before: classes, card });
    done.push(`${where} <${tag}> → tone ${card.tone}, size ${card.size}${card.rest.length ? `, "${card.rest.join(" ")}"` : ""}`);
  });
  if (changed) {
    const own = sf.statements.some((s) => (ts.isFunctionDeclaration(s) && s.name?.text === "Card") || (ts.isTypeAliasDeclaration(s) && s.name.text === "Card") || (ts.isInterfaceDeclaration(s) && s.name.text === "Card"));
    if (own) { hand.push(`${path}: has a "Card" of its own; rename it first`); done.splice(-changed); proof.splice(-changed); continue; }
    edit.apply({ write: !dry });
  }
  function maybe(n, attr) {
    const all = attr.initializer.getText(sf).split(/["'`\s{}(),?:]+/).filter(Boolean);
    const tone = handBuiltCard(all);
    if (!tone) return;
    const tag = n.tagName.getText(sf), where = `${path}:${lineOf(sf, n)}`;
    const reason = KEEP.find((k) => k.match(path, tag, all));
    if (reason) (kept[reason.why] ??= []).push(where);
    else hand.push(`${where} <${tag}> classes from several strings (${tone})`);
  }
}
export { proof };
console.log(`cards: ${done.length}`); if (process.argv.includes("--list")) for (const d of done) console.log("  " + d);
console.log(`\nkept as they are:`); for (const [why, list] of Object.entries(kept)) console.log(`  ${list.length}  ${why}\n       ${list.join("\n       ")}`);
console.log(`\nby hand (${hand.length}):`); for (const h of hand) console.log("  " + h);
