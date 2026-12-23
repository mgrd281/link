// The final words as one markdown file: node words-table.mjs > D3-WORDS.md
import { AFTER, PARTS } from "./words.mjs";
const L = ["de", "en", "ar"];
const leaves = (v, p = "") => (typeof v === "string" ? [[p, v]] : Array.isArray(v) && v.length === 0 ? [[p, "(leer)"]] : v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => leaves(x, p ? `${p}.${k}` : k)) : []);
const cell = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
for (const [part, words] of Object.entries({ ...PARTS, ...AFTER })) {
  console.log(`\n## ${part}\n\n| Key | de | en | ar |\n|---|---|---|---|`);
  const gone = [];
  for (const [key, w] of Object.entries(words)) {
    if (w === null) { gone.push(key); continue; }
    const by = Array.isArray(w) ? Object.fromEntries(L.map((l, i) => [l, w[i]])) : w;
    const all = Object.fromEntries(L.map((l) => [l, new Map(leaves(by[l]))]));
    for (const k of all.de.keys()) console.log(`| \`${key}${k ? `.${k}` : ""}\` | ${cell(all.de.get(k))} | ${cell(all.en.get(k))} | ${cell(all.ar.get(k))} |`);
  }
  if (gone.length) console.log(`\nRemoved: ${gone.map((k) => `\`${k}\``).join(", ")}.`);
}
