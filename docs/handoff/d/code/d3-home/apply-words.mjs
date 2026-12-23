#!/usr/bin/env node
/**
 * Writes one part's words into the three message files, and nothing else.
 *
 *   node apply-words.mjs <messages dir> <part> [<part> …]     (parts: trust pricing questions bookings frame gallery planned, or all of these;
 * after an answer: after-q1, after-steps)
 *
 * Keys keep their place; a new key goes to the end of its object; a removed key leaves. Running it twice changes nothing
 * the second time, so a lane that merges after another re-runs its own part instead of resolving a JSON conflict by hand.
 * It refuses a file that JSON.stringify(…, null, 2) would not write back byte for byte, so a diff only shows words.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { AFTER, PARTS } from "./words.mjs";

const ALL = { ...PARTS, ...AFTER };

const LOCALES = ["de", "en", "ar"];
const [dir, ...asked] = process.argv.slice(2);
const parts = asked.includes("all") ? Object.keys(PARTS) : asked;
if (!dir || parts.length === 0 || parts.some((part) => !(part in ALL))) {
  console.error(`usage: apply-words.mjs <messages dir> <${Object.keys(ALL).join("|")}|all> …`);
  process.exit(2);
}

const write = (value) => `${JSON.stringify(value, null, 2)}\n`;
const count = { set: 0, removed: 0, same: 0 };

LOCALES.forEach((locale, at) => {
  const file = join(dir, `${locale}.json`);
  const before = readFileSync(file, "utf8");
  const messages = JSON.parse(before);
  if (write(messages) !== before) throw new Error(`${file}: not in the repository's own format, left alone`);
  for (const part of parts) {
    for (const [key, words] of Object.entries(ALL[part])) {
      const path = key.split(".");
      const last = path.pop();
      let holder = messages;
      for (const step of path) {
        if (typeof holder[step] !== "object" || holder[step] === null) {
          if (words === null) { holder = null; break; }
          holder[step] = {};
        }
        holder = holder[step];
      }
      if (words === null) {
        if (holder && last in holder) { delete holder[last]; count.removed += 1; }
        else count.same += 1;
        continue;
      }
      const next = Array.isArray(words) ? words[at] : words[locale];
      if (next === undefined) throw new Error(`${key}: no ${locale}`);
      if (JSON.stringify(holder[last]) === JSON.stringify(next)) count.same += 1;
      else { holder[last] = next; count.set += 1; }
    }
  }
  writeFileSync(file, write(messages));
});
console.log(`${parts.join(", ")}: ${String(count.set)} written, ${String(count.removed)} removed, ${String(count.same)} already right (three files)`);
