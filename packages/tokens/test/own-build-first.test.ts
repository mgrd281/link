import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/**
 * The package's own code and tests read `src/generated/**`, which its build writes and git does not keep. Turborepo's
 * general rule builds only the packages one depends on (`^build`), so on a fresh checkout this package's checks ran beside
 * its own build and could not find the files (`creator-tokens.ts`, ADR 0137). packages/tokens/turbo.json asks for the
 * own build first.
 */
describe("the package's checks wait for its own build", () => {
  const { extends: from, tasks } = JSON.parse(readFileSync(new URL("../turbo.json", import.meta.url), "utf8")) as {
    extends: string[];
    tasks: Record<string, { dependsOn?: string[] }>;
  };

  it("in lint, typecheck and test, and otherwise keeps the repository's settings", () => {
    expect(from).toEqual(["//"]);
    expect(Object.keys(tasks).sort()).toEqual(["lint", "test", "typecheck"]);
    for (const [name, task] of Object.entries(tasks)) expect([name, task]).toEqual([name, { dependsOn: ["^build", "build"] }]);
  });
});
