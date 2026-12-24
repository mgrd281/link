import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import ts from "typescript";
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

/** What a piece of code takes from the stores, however it asks; types cost a build nothing. `names: null`: nobody can say which. */
function asksOf(file: string, text: string): { file: string; specifier: string; names: string[] | null }[] {
  const asks: ReturnType<typeof asksOf> = [];
  const isStore = (node: ts.Node | undefined): node is ts.StringLiteralLike => node !== undefined && ts.isStringLiteralLike(node) && STORES.some((store) => new RegExp(`(?:^|/)${store}(?:\\.tsx?)?$`).test(node.text));
  const taken = (elements: ts.NodeArray<ts.ImportSpecifier | ts.ExportSpecifier>) => elements.filter((element) => !element.isTypeOnly).map((element) => (element.propertyName ?? element.name).text);
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && isStore(node.moduleSpecifier)) {
      const clause = node.importClause;
      const typeOnly = clause?.phaseModifier === ts.SyntaxKind.TypeKeyword;
      const named = clause?.namedBindings && ts.isNamedImports(clause.namedBindings) ? taken(clause.namedBindings.elements) : null;
      if (!typeOnly) asks.push({ file, specifier: node.moduleSpecifier.text, names: clause?.name ? ["default", ...(named ?? [])] : named });
    } else if (ts.isExportDeclaration(node) && isStore(node.moduleSpecifier)) {
      if (!node.isTypeOnly) asks.push({ file, specifier: node.moduleSpecifier.text, names: node.exportClause && ts.isNamedExports(node.exportClause) ? taken(node.exportClause.elements) : null });
    } else if (ts.isCallExpression(node) && isStore(node.arguments[0])) {
      // import("…"), and whatever else is called with the file's name (require, a loader).
      asks.push({ file, specifier: node.arguments[0].text, names: null });
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
  return asks;
}

/** What is wrong with how a store is asked for: the build would carry the other one along, or lack a name at run time. */
function wrongWith({ file, specifier, names }: ReturnType<typeof asksOf>[number], standIn: readonly string[]): string[] {
  if (!STORES.some((store) => specifier === `@/features/account/${store}`)) return [`${file}: "${specifier}" is not the full name`];
  if (names === null) return [`${file}: takes the whole file, so nobody can say which names`];
  return names.filter((name) => !standIn.includes(name)).map((name) => `${file}: other-store.ts has no "${name}"`);
}

/** Every ask in the app's own code. */
const asks = () =>
  readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    .map((file) => ({ file, text: readFileSync(path.join(SRC, file), "utf8") }))
    .filter(({ text }) => STORES.some((store) => text.includes(store)))
    .flatMap(({ file, text }) => asksOf(file, text));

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

  it("is imported by its full name alone, and every name asked of it is in the file that stands in for it", async () => {
    const found = asks();
    for (const store of STORES) expect(found.filter(({ specifier }) => specifier.endsWith(`/${store}`)).map(({ file }) => file)).toContain("features/account/store.ts");
    const standIn = Object.keys(await import("./other-store"));
    expect(found.flatMap((ask) => wrongWith(ask, standIn))).toEqual([]);
  });

  // The build looks for the full name, so a relative import would put both stores into every page without a word.
  it.each([
    ['import * as own from "../../account/local-store";', "not the full name"],
    ['import { LocalAccountStore } from "./local-store"', "not the full name"],
    ["import { LocalAccountStore } from './local-store';", "not the full name"],
    ['import {\n  LocalAccountStore,\n} from "./local-store.ts";', "not the full name"],
    ['import "./local-store";', "not the full name"],
    ['const own = import("./local-store");', "not the full name"],
    ['const own = React.lazy(() => import("@/features/account/local-store"));', "takes the whole file"],
    ['import * as own from "@/features/account/deferred-store";', "takes the whole file"],
    ['export * from "@/features/account/deferred-store";', "takes the whole file"],
    ['import "@/features/account/deferred-store";', "takes the whole file"],
    ['import own from "@/features/account/local-store";', 'no "default"'],
    ['import { readDemo as own, type DemoFeed } from "@/features/account/local-store";', 'no "readDemo"'],
    ['export { readDemo } from "@/features/account/local-store";', 'no "readDemo"'],
  ])("finds %s", async (text, wrong) => {
    const standIn = Object.keys(await import("./other-store"));
    expect(asksOf("sample.ts", text).flatMap((ask) => wrongWith(ask, standIn))).toEqual([expect.stringContaining(wrong)]);
  });

  it("asks nothing of types, and of the names that are there", async () => {
    const standIn = Object.keys(await import("./other-store"));
    const fine = ['import type { DemoFeed } from "./local-store";', 'import type * as Own from "./local-store";', 'export type { DemoFeed } from "./local-store";', 'import { type DemoFeed, STORAGE_KEY as key } from "@/features/account/local-store";', 'import { a } from "./not-local-store";'];
    expect(fine.flatMap((text) => asksOf("sample.ts", text)).flatMap((ask) => wrongWith(ask, standIn))).toEqual([]);
  });

  it("is never made: a build that would is broken, and says so", async () => {
    const { LocalAccountStore, DeferredAccountStore, deviceAccounts } = await import("./other-store");
    expect(() => new LocalAccountStore()).toThrow("next.config.ts");
    expect(() => new DeferredAccountStore()).toThrow("next.config.ts");
    expect(deviceAccounts()).toEqual([]);
  });
});
