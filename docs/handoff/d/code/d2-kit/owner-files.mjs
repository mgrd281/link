// Filters a list of paths (stdin) to one owner's areas; [ and ] are escaped for git's pathspecs.
import { readFileSync } from "node:fs"; import { join } from "node:path"; import { inArea, REPO } from "./lib.mjs";
console.log(readFileSync(0, "utf8").trim().split("\n").filter((f) => f && inArea(join(REPO, f), process.argv[2])).join("\n"));
