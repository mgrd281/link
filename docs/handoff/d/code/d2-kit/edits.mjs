// Text edits by position, and import statements rewritten whole, so a codemod's diff holds only what it changed.
import { writeFileSync } from "node:fs";
import { parse, ts } from "./lib.mjs";

export class FileEdit {
  constructor(file) { this.file = file; const { sf, text } = parse(file); this.sf = sf; this.text = text; this.edits = []; this.add = new Map(); this.drop = new Map(); }
  replace(node, text) { this.edits.push([node.getStart(this.sf), node.getEnd(), text]); }
  range(start, end, text) { this.edits.push([start, end, text]); }
  /** Adds a named import (`name`, or `type name`). */
  use(module, name) { (this.add.get(module) ?? this.add.set(module, new Set()).get(module)).add(name); }
  /** Drops a named import, by its imported or local name. */
  unuse(module, name) { (this.drop.get(module) ?? this.drop.set(module, new Set()).get(module)).add(name); }
  imports() {
    const touched = new Set([...this.add.keys(), ...this.drop.keys()]);
    const statements = this.sf.statements.filter((s) => ts.isImportDeclaration(s) && s.importClause?.namedBindings && ts.isNamedImports(s.importClause.namedBindings));
    let homeless = [];
    for (const module of touched) {
      const own = statements.filter((s) => s.moduleSpecifier.text === module);
      const add = [...(this.add.get(module) ?? [])], drop = this.drop.get(module) ?? new Set();
      if (!own.length) { if (add.length) homeless.push([module, add]); continue; }
      own.forEach((st, index) => {
        const clause = st.importClause;
        const specs = clause.namedBindings.elements.map((e) => e.getText(this.sf));
        const kept = specs.filter((s) => { const bare = s.replace(/^type\s+/, ""); const [imported, local] = bare.split(/\s+as\s+/); return !drop.has(imported) && !drop.has(local ?? imported) || (add.includes(s)); });
        const extra = index === 0 ? add.filter((a) => !kept.some((k) => k.replace(/^type\s+/, "") === a.replace(/^type\s+/, ""))) : [];
        const key = (s) => s.replace(/^type\s+/, "").toLowerCase();
        const sorted = [...kept, ...extra];
        if (extra.length) sorted.sort((a, b) => key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);
        if (!extra.length && kept.length === specs.length) return;
        if (!sorted.length && !clause.name) { this.edits.push([st.getStart(this.sf), st.getEnd() + (this.text[st.getEnd()] === "\n" ? 1 : 0), "", st, module]); return; }
        const one = `{ ${sorted.join(", ")} }`;
        const multi = `{\n${sorted.map((s) => `  ${s},`).join("\n")}\n}`;
        const wasMulti = clause.namedBindings.getText(this.sf).includes("\n");
        const head = `${this.text.slice(st.getStart(this.sf), clause.namedBindings.getStart(this.sf))}${one} from "${module}";`;
        this.edits.push([clause.namedBindings.getStart(this.sf), clause.namedBindings.getEnd(), wasMulti && head.length > 100 ? multi : head.length > 140 ? multi : one]);
      });
    }
    for (const [module, add] of homeless) {
      const line = `import { ${add.sort().join(", ")} } from "${module}";`;
      // In the place of a statement that goes away, else before the first import that sorts after it.
      const gone = this.edits.find((e) => e[2] === "" && e[3]);
      if (gone) { gone[2] = `${line}\n`; gone[3] = undefined; continue; }
      const all = this.sf.statements.filter(ts.isImportDeclaration);
      const local = module.startsWith("@/") || module.startsWith(".");
      const next = all.find((s) => { const m = s.moduleSpecifier.text; const isLocal = m.startsWith("@/") || m.startsWith("."); return local ? isLocal && (module.startsWith("@/") ? m.startsWith(".") || m > module : m.startsWith(".") && m > module) : isLocal || m > module; });
      const at = next ? next.getStart(this.sf) : all.length ? all.at(-1).getEnd() + 1 : 0;
      // The first local import stands apart from the packages above it, as everywhere in the code base.
      const first = local && !next && !all.some((s) => /^(@\/|\.)/.test(s.moduleSpecifier.text));
      this.edits.push([at, at, `${first ? "\n" : ""}${line}\n`]);
    }
  }
  apply({ write = true } = {}) {
    this.imports();
    if (!this.edits.length) return false;
    let out = this.text;
    const sorted = this.edits.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
    for (let i = 1; i < sorted.length; i++) if (sorted[i][1] > sorted[i - 1][0]) throw new Error(`overlapping edits in ${this.file}: ${sorted[i].slice(0, 3)} / ${sorted[i - 1].slice(0, 3)}`);
    for (const [start, end, text] of sorted) out = out.slice(0, start) + text + out.slice(end);
    if (write) writeFileSync(this.file, out);
    this.out = out;
    return out !== this.text;
  }
}
