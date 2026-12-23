// The product's stylesheet of a copy, compiled by Tailwind alone (no Next build): node css.mjs <repo copy> <out.css> [extra source text file]
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const [repo, out, extra] = process.argv.slice(2);
const require = createRequire(join(repo, "apps/web/package.json"));
const postcss = require("postcss"), tailwind = require("@tailwindcss/postcss");
const from = join(repo, "apps/web/src/app/globals.css");
let css = readFileSync(from, "utf8");
if (extra) css += `\n@source "${extra}";\n`;
process.chdir(join(repo, "apps/web"));
const result = await postcss([tailwind({ base: join(repo, "apps/web"), optimize: false })]).process(css, { from });
writeFileSync(out, result.css);
console.log("css", result.css.length);
