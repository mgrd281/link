// D2.3, the fields: `SelectField` → the kit's `Select size="auto"`; the dashboard's own `TextArea` → a thin `TextAreaInput`
// around the kit's (in features/app and the consoles) or the kit's directly (outside the dashboard: DIRECT);
// `SwitchRow` and `SwitchListRow` → one `SwitchRow` in features/app/switch-row.tsx; `Tile` in a module of its own.
//   REPO=<copy> node codemod-fields.mjs            (one run for the whole repository: the old pieces are deleted in it)
import { copyFileSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { isTest, lineOf, rel, SRC, ts, visit, walk } from "./lib.mjs";
import { FileEdit } from "./edits.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const APP = join(SRC, "features/app"), FORM = join(APP, "form.tsx"), LIST = join(APP, "list.tsx"), OLD_ROW = join(APP, "settings/switch-list-row.tsx");
const DIRECT = /features\/(moderation|legal)\//;
const hand = [], done = {};
const count = (k) => { done[k] = (done[k] ?? 0) + 1; };

// 1. form.tsx: the three old pieces go, the wrapper comes.
{
  const edit = new FileEdit(FORM), { sf, text } = edit;
  const cut = (name) => {
    const st = sf.statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === name);
    if (!st) throw new Error(`form.tsx: no ${name}`);
    return [ts.getLeadingCommentRanges(text, st.getFullStart())?.at(-1)?.pos ?? st.getStart(sf), st.getEnd()];
  };
  const eat = (end) => end + /^\n*/.exec(text.slice(end))[0].length;
  const rows = sf.statements.find((s) => ts.isVariableStatement(s) && s.declarationList.declarations[0].name.text === "MAX_ROWS");
  const area = sf.statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === "TextArea");
  edit.range(ts.getLeadingCommentRanges(text, rows.getFullStart()).at(-1).pos, area.getEnd(), `/**
 * The kit's \`TextArea\` with the dashboard's ways, as \`TextInput\` is its \`TextField\`: \`onValue\` with the string, a
 * maximum that is counted and said when reached, the message always there so that a late error is announced.
 */
export function TextAreaInput({
  onValue,
  max,
  count = false,
  live = true,
  ...props
}: Omit<ComponentProps<typeof TextArea>, "onChange" | "onValueChange" | "maxLength" | "count"> & {
  onValue: (value: string) => void;
  max: number;
  /** Show the count from the first character, where the limit is part of the task ("in one sentence"). */
  count?: boolean | undefined;
}) {
  const t = useTranslations("app.form");
  return <TextArea {...props} live={live} maxLength={max} onValueChange={onValue} count={{ limitLabel: t("limit"), always: count }} />;
}`);
  for (const name of ["SelectField", "SwitchRow"]) { const [a, b] = cut(name); edit.range(a, eat(b), ""); }
  edit.use("@linkyo/ui", "TextArea");
  edit.use("react", "type ComponentProps");
  edit.apply();
}
// 2. The two new modules; list.tsx passes `Tile` on for its own rows only.
copyFileSync(join(here, "app/tile.tsx"), join(APP, "tile.tsx"));
copyFileSync(join(here, "app/switch-row.tsx"), join(APP, "switch-row.tsx"));
{
  const edit = new FileEdit(LIST), { sf, text } = edit;
  const st = sf.statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === "Tile");
  const start = ts.getLeadingCommentRanges(text, st.getFullStart()).at(-1).pos;
  edit.range(start, st.getEnd() + /^\n*/.exec(text.slice(st.getEnd()))[0].length, "");
  edit.use("./tile", "Tile");
  edit.apply();
}
rmSync(OLD_ROW);

// 3. Every caller.
const from = (file, target) => { const t = target.replace(/\.tsx$/, ""); if (!file.startsWith(APP + "/")) return `@/${relative(SRC, t)}`; const r = relative(dirname(file), t); return r.startsWith(".") ? r : `./${r}`; };
const points = (file, spec, target) => { const base = spec.startsWith("@/") ? join(SRC, spec.slice(2)) : spec.startsWith(".") ? join(dirname(file), spec) : ""; return `${base}.tsx` === target; };
for (const file of walk(SRC)) {
  if ([FORM, LIST].includes(file) || file === join(APP, "switch-row.tsx")) continue;
  const edit = new FileEdit(file), { sf } = edit;
  const imported = new Map();
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !st.importClause?.namedBindings?.elements) continue;
    const module = st.moduleSpecifier.text;
    for (const e of st.importClause.namedBindings.elements) {
      if (points(file, module, FORM) && ["SelectField", "TextArea", "SwitchRow"].includes(e.name.text)) imported.set(e.name.text, module);
      if (points(file, module, OLD_ROW)) imported.set("SwitchListRow", module);
      if (points(file, module, LIST) && e.name.text === "Tile") imported.set("Tile", module);
    }
  }
  if (!imported.size) continue;
  if (isTest(file)) { hand.push(`${rel(file)}: a test imports ${[...imported.keys()]}`); continue; }
  const direct = DIRECT.test(file);
  const renames = { SelectField: "Select", SwitchListRow: "SwitchRow", ...(direct ? {} : { TextArea: "TextAreaInput" }) };
  visit(sf, (n) => {
    const opening = ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n);
    if (!opening && !ts.isJsxClosingElement(n)) return;
    const tag = n.tagName.getText(sf);
    if (!imported.has(tag)) return;
    if (renames[tag]) edit.replace(n.tagName, renames[tag]);
    if (!opening) return;
    count(tag);
    const attr = (name) => n.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText(sf) === name);
    if (tag === "SelectField") {
      edit.replace(attr("onValue").name, "onValueChange");
      const at = (n.typeArguments ? n.typeArguments.end + 1 : n.tagName.getEnd());
      const first = n.attributes.properties[0];
      const lead = edit.text.slice(at, first.getStart(sf));
      edit.range(at, at, `${lead}size="auto"`);
    }
    if (tag === "TextArea" && direct) {
      edit.replace(attr("onValue").name, "onValueChange");
      edit.replace(attr("max").name, "maxLength");
      const last = n.attributes.properties.at(-1);
      const lead = edit.text.slice(n.attributes.properties.at(-2).getEnd(), last.getStart(sf));
      edit.range(last.getEnd(), last.getEnd(), `${lead}live${lead}count={{ limitLabel: tForm("limit") }}`);
      let fn = n; while (fn && !(ts.isFunctionDeclaration(fn) && fn.body)) fn = fn.parent;
      const words = fn.body.statements.find((s) => ts.isVariableStatement(s) && /^const t = useTranslations\(/.test(s.getText(sf)));
      edit.range(words.getEnd(), words.getEnd(), `
  // The words at the limit; every page of the website carries them (client-messages.ts, SITE).
  const tForm = useTranslations("app.form");`);
    }
    for (const p of n.attributes.properties) if (tag === "SwitchRow" && ts.isJsxAttribute(p) && p.name.getText(sf).startsWith("data-")) { edit.range(p.getFullStart(), p.getEnd(), ""); hand.push(`${rel(file)}:${lineOf(sf, n)}: dropped ${p.getText(sf)} (the old SwitchRow never passed it on, nothing reads it)`); }
  });
  for (const [name, module] of imported) {
    edit.unuse(module, name);
    if (name === "SelectField") edit.use("@linkyo/ui", "Select");
    if (name === "TextArea") direct ? edit.use("@linkyo/ui", "TextArea") : edit.use(module, "TextAreaInput");
    if (name === "SwitchRow" || name === "SwitchListRow") edit.use(from(file, join(APP, "switch-row.tsx")), "SwitchRow");
    if (name === "Tile") edit.use(from(file, join(APP, "tile.tsx")), "Tile");
  }
  edit.apply();
}
// 4. The unit test that names the old row.
{
  const file = join(APP, "publishing/boundaries.test.ts"), text = readFileSync(file, "utf8");
  if (!text.includes("(SwitchListRow has its own module)")) throw new Error("boundaries.test.ts: the title changed");
  writeFileSync(file, text.replace("(SwitchListRow has its own module)", "(SwitchRow has its own module)"));
}
console.log("call sites:", done, "\nby hand:"); for (const h of hand) console.log("  " + h);
