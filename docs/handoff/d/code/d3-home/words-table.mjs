// Prints words.mjs as markdown tables for the contract.
import { AFTER, PARTS } from "./words.mjs";
const flat = (v, p, out) => { if (typeof v === "string") out[p] = v; else for (const [k, x] of Object.entries(v)) flat(x, p ? `${p}.${k}` : k, out); return out; };
const cell = (s) => (s ?? "").replaceAll("|", "\\|").replaceAll("\n", " ");
for (const [part, keys] of Object.entries({ ...PARTS, ...AFTER })) {
  console.log(`\n**\`${part}\`**\n\n| Key | de | en | ar |\n|---|---|---|---|`);
  const gone = [];
  for (const [key, words] of Object.entries(keys)) {
    if (words === null) { gone.push(`\`${key}\``); continue; }
    if (Array.isArray(words)) { console.log(`| \`${key}\` | ${words.map(cell).join(" | ")} |`); continue; }
    const [de, en, ar] = ["de", "en", "ar"].map((l) => flat(words[l], "", {}));
    for (const k of Object.keys(de)) console.log(`| \`${key}.${k}\` | ${cell(de[k])} | ${cell(en[k])} | ${cell(ar[k])} |`);
  }
  if (gone.length) console.log(`\nRemoved: ${gone.join(", ")}.`);
}
