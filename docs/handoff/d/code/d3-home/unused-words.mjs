#!/usr/bin/env node
// Which `marketing.*` leaves no source file could read: for each branch, the last two path steps are searched as text in src and e2e.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
const ROOT = process.argv[2] ?? "/home/user/link-prod/apps/web";
const source = execFileSync("grep", ["-rhE", "[a-zA-Z]", "--include=*.ts", "--include=*.tsx", "--include=*.mjs", "--exclude-dir=node_modules", "src", "e2e", "scripts"], { cwd: ROOT, maxBuffer: 1 << 29 }).toString();
const de = JSON.parse(readFileSync(`${ROOT}/src/messages/de.json`, "utf8")).marketing;
const branches = process.argv.slice(3);
for (const branch of branches) {
  let value = de; for (const step of branch.split(".")) value = value?.[step];
  const needles = [`marketing.${branch}`, `"${branch}`, `\`${branch}`, `'${branch}`, `"${branch.split(".").slice(-1)[0]}"`, `.${branch.split(".").slice(-1)[0]}.`];
  const hits = needles.map((needle) => [needle, source.split(needle).length - 1]).filter(([, n]) => n > 0);
  console.log(branch.padEnd(22), value === undefined ? "(no such key)" : "", hits.length ? hits.map(([n, c]) => `${n} x${c}`).join("  ") : "nothing reads it");
}
