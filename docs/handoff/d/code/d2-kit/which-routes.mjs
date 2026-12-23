// Usage: node which-routes.mjs <appDir> <distDir> <needle> -> routes whose first load (or dynamic) carries the needle
process.env.NEXT_DIST_DIR = process.argv[3];
const appDir = process.argv[2];
const { readRoutes } = await import(`${appDir}/scripts/check-route-budgets.mjs`);
const { readFileSync } = await import("node:fs");
const { join } = await import("node:path");
const routes = readRoutes(appDir);
const cache = new Map();
const text = (f) => cache.get(f) ?? (cache.set(f, readFileSync(join(appDir, f), "utf8")), cache.get(f));
for (const needle of process.argv.slice(4)) {
  const first = [], later = [];
  for (const [route, r] of Object.entries(routes)) {
    if (r.pageChunks.some((c) => text(c.file).includes(needle))) first.push(route);
    else if (r.dynamic.list.some((c) => text(c.file).includes(needle))) later.push(route);
  }
  console.log(`\n"${needle}"\n first load (${first.length}): ${first.join(" ")}\n later (${later.length}): ${later.join(" ")}`);
}
