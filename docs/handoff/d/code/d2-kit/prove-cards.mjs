// The cards codemod proved without a picture: for every converted surface the class set before must equal the class set
// `Card` renders, but for the two pairs of names that mean one token (rounded-lg = rounded-card, rounded-xl = rounded-panel)
// and for `text-fg`. Compares the tree before (BASE, default the read-only copy) with the converted copy (REPO).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { REPO } from "./lib.mjs";
const require = createRequire(join(REPO, "packages/ui/package.json"));
const { build } = createRequire(require.resolve("vitest/package.json"))("vite");
const BASE = process.env.BASE ?? "/home/user/link-prod";
const out = join(REPO, "../bundle");
await build({ root: join(REPO, "packages/ui"), logLevel: "error", configFile: false, build: { outDir: out, emptyOutDir: true, minify: false, lib: { entry: join(REPO, "packages/ui/src/card.tsx"), formats: ["cjs"], fileName: () => "card.cjs" }, rollupOptions: { external: [/^react/, /^radix-ui/] } } });
const Module = require("node:module");
const load = Module.createRequire(join(REPO, "packages/ui/package.json"));
const m = { exports: {} };
new Function("module", "exports", "require", readFileSync(join(out, "card.cjs"), "utf8"))(m, m.exports, load);
const { cardVariants } = m.exports;
const same = { "rounded-lg": "rounded-card", "rounded-xl": "rounded-panel" };
const { proof } = await import("./codemod-cards.mjs");
const { cn } = await (async () => { const o = join(REPO, "../bundle-cn"); await build({ root: join(REPO, "packages/ui"), logLevel: "error", configFile: false, build: { outDir: o, emptyOutDir: true, minify: false, lib: { entry: join(REPO, "packages/ui/src/lib/cn.ts"), formats: ["cjs"], fileName: () => "cn.cjs" } } }); const n = { exports: {} }; new Function("module", "exports", "require", readFileSync(join(o, "cn.cjs"), "utf8"))(n, n.exports, load); return n.exports; })();
let bad = 0;
const added = {};
for (const { where, before, card } of proof) {
  const after = cn(cardVariants({ tone: card.tone, size: card.size, interactive: false }), card.rest.join(" ")).split(/\s+/).filter((c) => c !== "border-0");
  const a = new Set(before.map((c) => same[c] ?? c)), b = new Set(after);
  const lost = [...a].filter((c) => !b.has(c)), won = [...b].filter((c) => !a.has(c));
  for (const w of won) added[w] = (added[w] ?? 0) + 1;
  if (lost.length || won.some((w) => w !== "text-fg" && w !== card.inherited)) { bad++; console.log(`DIFFERENT ${where}\n   lost ${lost} won ${won}`); }
}
console.log(`\n${proof.length} surfaces compared, ${bad} different; classes Card adds: ${JSON.stringify(added)}`);
