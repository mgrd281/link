// Who still imports a name the last commit bans (config/eslint/lucide-aliases.final.js): REPO=<tree> node check-aliases.mjs
import { join } from "node:path"; import { parse, rel, REPO, ts, walk } from "./lib.mjs"; import { LUCIDE_ALIASES, lucideExportNames } from "./config/eslint/lucide-aliases.final.js";
const banned = new Map(Object.keys(LUCIDE_ALIASES).flatMap((a) => lucideExportNames(a).map((n) => [n, a]))); let n = 0;
for (const root of ["apps/web/src", "apps/web/e2e", "packages/ui/src", "packages/ui/test"]) for (const f of walk(join(REPO, root))) for (const st of parse(f).sf.statements) if ((ts.isImportDeclaration(st) || ts.isExportDeclaration(st)) && st.moduleSpecifier?.text === "lucide-react") for (const e of st.importClause?.namedBindings?.elements ?? st.exportClause?.elements ?? []) { const g = (e.propertyName ?? e.name).text; if (banned.has(g)) { n++; console.log(rel(f), g, "→", LUCIDE_ALIASES[banned.get(g)]); } }
console.log(n, "left");
