import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * A build with real accounts does not carry the demo's account store, nor a demo the real one's (ADR 0137). Which file a
 * build puts in place of the other store stands in next.config.ts; that a finished build really leaves it out is looked at
 * in e2e/auth-speed-app.spec.ts.
 */
const WEB = path.resolve(import.meta.dirname, "../../..");
const SRC = path.join(WEB, "src");
const STORES = ["deferred-store", "local-store"] as const;

async function aliases(url: string, key: string): Promise<[string, unknown][]> {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", url);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", key);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
  vi.stubEnv("NEXT_PUBLIC_BOOKINGS", "");
  const { default: config } = await import("../../../next.config");
  return Object.entries(config.turbopack?.resolveAlias ?? {}).filter(([name]) => name.startsWith("@/features/account/"));
}

/** Every import of a store in the app's own code, with the names it takes; types cost a build nothing. */
function importsOf(store: (typeof STORES)[number]): { file: string; specifier: string; names: string[] }[] {
  const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file));
  return files.flatMap((file) =>
    [...readFileSync(path.join(SRC, file), "utf8").matchAll(/^(?:import|export) (?!type\b)\{([^}]*)\} from "([^"]+)";$/gm)].flatMap(([, names = "", specifier = ""]) =>
      specifier.endsWith(`/${store}`) ? [{ file, specifier, names: names.split(",").flatMap((name) => (/^\s*type\s/.test(name) ? [] : [name.trim().split(" as ")[0] ?? ""])).filter(Boolean) }] : [],
    ),
  );
}

describe("the account store a build does not use", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ["real accounts", "https://abcdefghijklmnopqrst.supabase.co", "sb_publishable_x", "local-store"],
    ["an address without its key: the demo", "https://abcdefghijklmnopqrst.supabase.co", "", "deferred-store"],
    ["the demo", "", "", "deferred-store"],
  ])("%s", { timeout: 60_000 }, async (_name, url, key, other) => {
    const found = await aliases(url, key);
    expect(found).toEqual([[`@/features/account/${other}`, "./src/features/account/other-store.ts"]]);
    for (const [, file] of found) expect(existsSync(path.join(WEB, String(file)))).toBe(true);
  });

  it.each(STORES)("%s is imported by its full name alone, and every name asked of it is in the file that stands in for it", async (store) => {
    const standIn = await import("./other-store");
    const found = importsOf(store);
    expect(found.map(({ file }) => file)).toContain("features/account/store.ts");
    for (const { file, specifier, names } of found) {
      expect(specifier, file).toBe(`@/features/account/${store}`);
      expect(Object.keys(standIn), file).toEqual(expect.arrayContaining(names));
    }
  });

  it("is never made: a build that would is broken, and says so", async () => {
    const { LocalAccountStore, DeferredAccountStore, deviceAccounts } = await import("./other-store");
    expect(() => new LocalAccountStore()).toThrow("next.config.ts");
    expect(() => new DeferredAccountStore()).toThrow("next.config.ts");
    expect(deviceAccounts()).toEqual([]);
  });
});
