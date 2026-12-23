// Every changed or new file of the copy still parses.
import { execFileSync } from "node:child_process"; import { readFileSync } from "node:fs"; import { join } from "node:path"; import { REPO, ts } from "./lib.mjs";
const git = (...a) => execFileSync("git", ["-C", REPO, ...a], { encoding: "utf8" }).trim().split("\n").filter(Boolean);
const files = [...new Set([...git("diff", "--name-only", process.argv[2] ?? "HEAD"), ...git("ls-files", "-o", "--exclude-standard")])].filter((f) => /\.tsx?$/.test(f));
let bad = 0;
for (const f of files) { let text; try { text = readFileSync(join(REPO, f), "utf8"); } catch { continue; } const s = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS); for (const d of s.parseDiagnostics) { bad++; console.log(f, s.getLineAndCharacterOfPosition(d.start).line + 1, ts.flattenDiagnosticMessageText(d.messageText, " ")); } }
console.log(`${files.length} files parsed, ${bad} errors`);
