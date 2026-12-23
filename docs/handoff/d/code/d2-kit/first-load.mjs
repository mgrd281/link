// Usage: node first-load.mjs <appDir> <distDir> <route> [needle...]
// Prints the exact first-load bytes of a route and which first-load chunks carry each needle.
process.env.NEXT_DIST_DIR = process.argv[3];
const appDir = process.argv[2];
const { readRoutes, gzipSize, DIST } = await import(`${appDir}/scripts/check-route-budgets.mjs`);
const { readFileSync } = await import("node:fs");
const { join } = await import("node:path");
const routes = readRoutes(appDir);
const list = process.argv[4] === "*" ? Object.keys(routes.routes ?? routes) : process.argv[4].split(",");
const all = routes.routes ?? routes;
for (const route of list) {
  const r = all[route];
  if (!r) { console.log(route, "missing", Object.keys(all).slice(0, 3)); continue; }
  console.log(route, Object.keys(r).join(" "));
  console.log(JSON.stringify(r, (k, v) => (Array.isArray(v) && v.length > 3 ? v.length + " items" : v)).slice(0, 400));
}
