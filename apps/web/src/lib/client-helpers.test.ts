import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Static guard: a server module never calls a helper that `@linkyo/ui` exports from a "use client" module. Next
 * answers such a call with an error page at runtime ("Attempted to call buttonVariants() from the server"), while
 * unit tests, which do not split server and client, pass. A server module renders the component instead
 * (`<Button>`, `<Button asChild>` around a link).
 */

const SRC = path.resolve(import.meta.dirname, "..");
/** The value helpers of `@linkyo/ui`'s client modules (`packages/ui/src/button.tsx`). */
const CLIENT_HELPERS = ["buttonVariants"];

function sources(dir: string, out: { file: string; text: string }[] = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) sources(full, out);
    else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) out.push({ file: path.relative(SRC, full), text: readFileSync(full, "utf8") });
  }
  return out;
}

describe("client helpers", () => {
  it("are called only from client modules", () => {
    const calls = sources(SRC)
      .filter(({ text }) => !/^\s*["']use client["']/.test(text))
      .flatMap(({ file, text }) => CLIENT_HELPERS.filter((name) => new RegExp(String.raw`\b${name}\s*\(`).test(text)).map((name) => `${file}: ${name}()`));
    expect(calls).toEqual([]);
  });
});
