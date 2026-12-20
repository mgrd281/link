import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * A variable of an `@theme inline` block that points at another variable (`--color-creator-fg: var(--creator-fg)`) is
 * declared on `:root`, where the theme engine's `--creator-*` do not exist yet: there its value is invalid, and every
 * element inherits that invalid value. Utilities are safe (`inline` writes `var(--creator-fg)` into them), but a
 * hand-written `var(--color-creator-fg)` in an arbitrary value or in CSS resolves to nothing: a
 * `[--color-focus:var(--color-creator-fg)]` once left every creator-tone piece of the kit without a focus outline
 * (WCAG 2.4.7). Code names the role the theme sets instead (`var(--creator-fg)`).
 */

const WEB = path.resolve(import.meta.dirname, "..", "..");
const REPO = path.resolve(WEB, "..", "..");
const theme = readFileSync(path.join(REPO, "packages/tokens/dist/tailwind/theme.css"), "utf8");

/** The names declared in every `@theme inline` block whose value reads another variable. */
function inlineIndirections(source: string): string[] {
  const names: string[] = [];
  for (const match of source.matchAll(/@theme inline\s*\{([^}]*)\}/g)) {
    for (const declaration of (match[1] ?? "").matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
      if (declaration[2]?.includes("var(")) names.push(declaration[1] ?? "");
    }
  }
  return names;
}

function sources(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "generated" || entry.startsWith(".")) continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) found.push(...sources(full));
    else if (/\.(?:tsx?|css)$/.test(entry) && !/\.test\.tsx?$/.test(entry)) found.push(full);
  }
  return found;
}

describe("variables of @theme inline", () => {
  const names = inlineIndirections(theme);

  it("are found in the token build (the creator roles among them)", () => {
    expect(names).toContain("--color-creator-fg");
    expect(names).toContain("--color-creator-accent-edge");
  });

  it("are never read through var() in the kit or the app: code reads the role the theme sets", () => {
    const pattern = new RegExp(`var\\(\\s*(${names.map((name) => name.replace(/[-]/g, "\\-")).join("|")})\\s*[,)]`, "g");
    const offenders: string[] = [];
    for (const file of [...sources(path.join(REPO, "packages/ui/src")), ...sources(path.join(WEB, "src"))]) {
      const text = readFileSync(file, "utf8");
      for (const match of text.matchAll(pattern)) offenders.push(`${path.relative(REPO, file)}: ${match[0]}`);
    }
    expect(offenders).toEqual([]);
  });

  it("the check catches the spelling that broke the focus outline", () => {
    const pattern = new RegExp(`var\\(\\s*(${names.join("|")})\\s*[,)]`);
    expect(pattern.test("[--color-focus:var(--color-creator-fg)]")).toBe(true);
    expect(pattern.test("[--color-focus:var(--creator-fg)]")).toBe(false);
  });
});
