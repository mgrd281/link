// What the changed kit parts weigh alone (minified, gzip), old and new: an estimate; the real build decides.
import { createRequire } from "node:module";
import { gzipSync } from "node:zlib";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
const [oldRepo, newRepo] = ["/home/user/link-prod", process.env.REPO];
const require = createRequire(join(newRepo, "packages/ui/package.json"));
const { build } = createRequire(require.resolve("vitest/package.json"))("vite");
const entry = join(newRepo, "../weigh-entry.ts");
const size = async (repo, code) => {
  writeFileSync(entry, code.replaceAll("@ui", join(repo, "packages/ui/src")));
  const res = await build({ root: join(newRepo, "packages/ui"), logLevel: "error", configFile: false, build: { write: false, minify: true, lib: { entry, formats: ["es"], fileName: () => "x.js" }, rollupOptions: { external: [/^react/, /^radix-ui/, /^lucide-react/, /^@linkyo\/tokens/, /^motion/, /^class-variance/, /^tailwind-merge/] } } });
  return gzipSync((Array.isArray(res) ? res[0] : res).output[0].code).length;
};
const base = 'import { cn } from "@ui/lib/cn"; import { Icon } from "@ui/icon"; console.log(cn, Icon);';
for (const [name, file] of [["Card", "card"], ["Select", "select"], ["TextArea", "text-area"], ["Tabs", "tabs"], ["EmptyState", "empty-state"]]) {
  const code = `${base} import { ${name} } from "@ui/${file}"; console.log(${name});`;
  const row = [];
  for (const repo of [oldRepo, newRepo]) row.push((await size(repo, code)) - (await size(repo, base)));
  console.log(`${name.padEnd(11)} old ${row[0]} B   new ${row[1]} B`);
}
