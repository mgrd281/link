// Usage: node glyphs-in-first-load.mjs <appDir> <distDir> <routes comma separated>
// Which lucide glyphs (createLucideIcon names) are in a route's first load, how many bytes they take, and whether the
// kit's registry object (`icons`) is there.
process.env.NEXT_DIST_DIR = process.argv[3];
const appDir = process.argv[2];
const { readRoutes, gzipSize } = await import(`${appDir}/scripts/check-route-budgets.mjs`);
const { readFileSync } = await import("node:fs");
const { join } = await import("node:path");
const routes = readRoutes(appDir);
const wanted = process.argv[4] === "*" ? Object.keys(routes) : process.argv[4].split(",");
for (const route of wanted) {
  const r = routes[route];
  const glyphs = new Map();
  let registry = [];
  for (const chunk of r.pageChunks) {
    const text = readFileSync(join(appDir, chunk.file), "utf8");
    for (const m of text.matchAll(/\("([a-z0-9-]+)",\[\["(?:path|circle|rect|line|polyline|polygon|ellipse)"/g)) {
      glyphs.set(m[1], [...(glyphs.get(m[1]) ?? []), chunk.file.split("/").pop()]);
    }
    if (/cancelBooking:/.test(text)) registry.push(`${chunk.file.split("/").pop()} (${chunk.gzip} gz)`);
  }
  const dup = [...glyphs].filter(([, f]) => f.length > 1).length;
  console.log(route, "glyphs", glyphs.size, "in more than one chunk", dup, "registry in", registry.join(", ") || "none", "| calendar-sync", glyphs.get("calendar-sync") ?? "-");
  if (process.argv[5] === "list") console.log([...glyphs.keys()].sort().join(" "));
}
