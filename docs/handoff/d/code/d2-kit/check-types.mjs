// Type errors of the changed files only (their imports are read, not checked): REPO=<copy> node check-types.mjs [base]
import { execFileSync } from "node:child_process"; import { existsSync } from "node:fs"; import { join } from "node:path"; import { REPO, ts } from "./lib.mjs";
const web = join(REPO, "apps/web");
const git = (...a) => execFileSync("git", ["-C", REPO, ...a], { encoding: "utf8" }).trim().split("\n").filter(Boolean);
const files = [...new Set([...(process.env.ALSO ? git("ls-files", ...process.env.ALSO.split(" ")) : []), ...git("diff", "--name-only", process.argv[2] ?? "HEAD"), ...git("ls-files", "-o", "--exclude-standard")])].filter((f) => /^apps\/web\/src\/.*\.tsx?$/.test(f)).map((f) => join(REPO, f)).filter(existsSync);
const cfg = ts.getParsedCommandLineOfConfigFile(join(web, "tsconfig.json"), { noEmit: true, incremental: false }, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: (d) => { throw new Error(String(d.messageText)); } });
const program = ts.createProgram({ rootNames: [...files, join(web, "next-env.d.ts"), ...cfg.fileNames.filter((f) => /\.d\.ts$|\/global\.ts$/.test(f) && !f.includes(".next"))].filter(existsSync), options: cfg.options });
let n = 0;
for (const f of files) { const sf = program.getSourceFile(f); for (const d of [...program.getSyntacticDiagnostics(sf), ...program.getSemanticDiagnostics(sf)]) { n++; const p = sf.getLineAndCharacterOfPosition(d.start); console.log(`${f.replace(REPO + "/", "")}:${p.line + 1} ${ts.flattenDiagnosticMessageText(d.messageText, " ").slice(0, 260)}`); } }
console.log(`${files.length} files checked, ${n} errors`);
