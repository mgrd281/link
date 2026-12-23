// Writes packages/ui/src/glyphs.ts of the copy from icon-meanings.mjs (one source for the kit, the codemod and the contract).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "./lib.mjs";
import { GLYPHS } from "./icon-meanings.mjs";
const out = `/**
 * Meanings used on a few screens, one glyph each (ADR 0127, D2.4). \`icons\` (./icons.ts) holds the shared vocabulary in one
 * object, which every page that draws an icon loads whole; these are single names, so a page loads only those it draws.
 * A meaning that more than a few areas share moves to \`icons\`; a table of pictograms for content (a page kind, a block type)
 * lives beside its screen in a file named \`*-icons.ts\`, the one place outside the kit where lucide is imported directly.
 *
 * Re-exports only: no constant, no object, or the bundler would keep them all.
 */
${Object.entries(GLYPHS).map(([name, [glyph, about]]) => `/** ${about} */\nexport { ${glyph} as ${name} } from "lucide-react";`).join("\n")}
`;
writeFileSync(join(REPO, "packages/ui/src/glyphs.ts"), out);
console.log(Object.keys(GLYPHS).length, "meanings written");
