// The two new rules alone over apps/web/src (syntax only, a few seconds): REPO=<tree> node lint-kit-rules.mjs [area] [--list]
import { readFileSync } from "node:fs"; import { createRequire } from "node:module"; import { join, relative } from "node:path";
import { areaOf, inArea, isTest, REPO, SRC, walk } from "./lib.mjs";
import { HAND_BUILT_SURFACES, DIRECT_GLYPHS } from "./config/eslint/kit-exceptions.js";
import card from "./config/eslint/rules/no-hand-built-card.js"; import icons from "./config/eslint/rules/icons-from-kit.js";
const require = createRequire(join(REPO, "packages/config/package.json"));
const { Linter } = require("eslint"); const tseslint = require("typescript-eslint");
const linter = new Linter({ configType: "flat", cwd: join(REPO, "apps/web") });
// The rule names are the real ones, so that a file's eslint-disable comments count; the token guard is a stand-in here.
const plugins = { linkyo: { rules: { "no-hand-built-card": card, "icons-from-kit": icons, "no-raw-design-values": { create: () => ({}) } } } };
const config = [{ files: ["**/*.{ts,tsx}"], languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } }, plugins, rules: { "linkyo/no-hand-built-card": 1, "linkyo/icons-from-kit": 1 }, linterOptions: { reportUnusedDisableDirectives: "off" } }, { files: HAND_BUILT_SURFACES, rules: { "linkyo/no-hand-built-card": 0 } }, { files: DIRECT_GLYPHS, rules: { "linkyo/icons-from-kit": 0 } }];
const want = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : null, count = {};
for (const file of walk(SRC)) {
  if (isTest(file) || (want && !inArea(file, want))) continue;
  for (const m of linter.verify(readFileSync(file, "utf8"), config, file)) {
    if (!m.ruleId?.startsWith("linkyo/")) { if (m.fatal) console.log("PARSE", file, m.message); continue; }
    ((count[areaOf(file)] ??= {})[m.ruleId] ??= 0); count[areaOf(file)][m.ruleId]++;
    if (process.argv.includes("--list")) console.log(`${relative(SRC, file)}:${m.line} ${m.ruleId} ${m.message.slice(0, 60)}`);
  }
}
console.log(count);
