import path from "node:path";

import { defineConfig } from "vitest/config";

export default defineConfig({
  // "server-only" is Next's compiler marker (it fails a client bundle); outside Next it is an empty module.
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "server-only": path.resolve(import.meta.dirname, "node_modules/next/dist/compiled/server-only/empty.js"),
    },
  },
  // lazy-parts.vitest.ts: the parts creator pages load lazily, as the server renders them (ADR 0008).
  // A test that writes JSX itself is a .test.tsx (directions/poster/events.test.tsx, ADR 0104). TypeScript leaves out
  // a .tsx whose .ts twin sits beside it (events.test.ts), so tsconfig.json names that one in `files`.
  test: { include: ["src/**/*.test.ts", "src/**/*.test.tsx"], setupFiles: ["src/lazy-parts.vitest.ts"] },
});
