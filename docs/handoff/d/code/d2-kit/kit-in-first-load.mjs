// Which kit parts a route's first load names, before and after: node kit-in-first-load.mjs (REPO = the tree to read)
import { readFileSync } from "node:fs";
import { firstLoadFiles } from "./client-graph.mjs";
import { parse, rel, ts } from "./lib.mjs";
const ROUTES = ["[locale]", "[locale]/app/(shell)", "[locale]/app/(shell)/editor", "[locale]/app/(shell)/design", "[locale]/app/(shell)/settings", "[locale]/app/(shell)/media-kit", "[locale]/app/(shell)/bookings", "[locale]/app/(shell)/bookings/services", "[locale]/app/(shell)/bookings/hours", "[locale]/app/(shell)/bookings/options", "[locale]/signup", "[locale]/kuendigen", "[locale]/melden", "u/[username]", "[locale]/p/[slug]", "b/[key]", "[locale]/termin"];
import { existsSync } from "node:fs"; import { join } from "node:path"; import { SRC } from "./lib.mjs";
const WATCH = ["Card", "Select", "TextArea", "EmptyState", "Tabs", "TabsRoot", "Switch", "Icon"];
const out = {};
for (const route of ROUTES) {
  const dir = existsSync(join(SRC, "app", route)) ? route : route.replace("[locale]/", "[locale]/(site)/");
  if (!existsSync(join(SRC, "app", dir))) { out[route] = "no such folder"; continue; }
  const found = {};
  for (const f of firstLoadFiles(dir)) {
    if (!f.includes("/apps/web/src/")) continue;
    for (const st of parse(f).sf.statements) if (ts.isImportDeclaration(st) && st.moduleSpecifier.text === "@linkyo/ui" && st.importClause?.namedBindings?.elements) for (const e of st.importClause.namedBindings.elements) if (WATCH.includes((e.propertyName ?? e.name).text)) (found[(e.propertyName ?? e.name).text] ??= []).push(rel(f).split("/").slice(-1)[0]);
  }
  out[route] = Object.fromEntries(Object.entries(found).map(([k, v]) => [k, v.length > 3 ? v.length : v.join(",")]));
}
console.log(JSON.stringify(out, null, 0).replace(/},/g, "},\n"));
