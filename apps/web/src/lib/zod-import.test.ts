import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Zod is taken as `import * as z from "zod"` and in no other way (ADR 0137). The names `z` and `default` are one object
 * with everything in it, its messages in fifty languages too, so a page that needs one check gets all of it, 90 KB
 * gzip. Taken as a namespace, the build keeps only what a file calls: 51 KB less on every page that still needs Zod.
 * `import("zod")`, `require` and `export … from "zod"` hand on the whole library too, and `zod/v4` is the same one by
 * another name.
 */
const ROOT = path.resolve(import.meta.dirname, "../../../..");
const FOLDERS = ["apps/web/src", "packages/blocks/src", "packages/tokens/src", "packages/ui/src"];

const NAMED = ['import { z } from "zod";'];
/**
 * The last ones, and how each takes it. The three screens of the team and the demo's account store ask Zod one question, whether
 * an address is one, and leave it for `isEmail` (lib/is-email.ts); the store asks later and in the demo only. The fifth is one
 * customer's page, read on the server, which is not touched.
 */
const KNOWN: Readonly<Record<string, readonly string[]>> = {
  "apps/web/src/features/account/local-store.ts": ['import("zod")'],
  "apps/web/src/features/admin/creator-screen.tsx": NAMED,
  "apps/web/src/features/admin/creators-screen.tsx": NAMED,
  "apps/web/src/features/admin/team-screen.tsx": NAMED,
  "apps/web/src/features/previews/server/chili-google-reviews.ts": NAMED,
};

const isZod = (node: ts.Node | undefined): boolean => node !== undefined && ts.isStringLiteralLike(node) && /^zod(?:\/|$)/.test(node.text);
/** `import { type A }` brings a type and no code, like `import type { A }`. */
const typesOnly = (elements: readonly { isTypeOnly: boolean }[]): boolean => elements.length > 0 && elements.every((one) => one.isTypeOnly);

/** Every place in a file that takes Zod in another way than `import * as z from "zod"`, as it is written. */
function wholeZod(name: string, text: string): string[] {
  if (!/["'`]zod[/"'`]/.test(text)) return [];
  const source = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, name.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    let whole = false;
    if (ts.isImportDeclaration(node) && isZod(node.moduleSpecifier)) {
      const clause = node.importClause;
      const names = clause?.namedBindings;
      if (clause?.phaseModifier === ts.SyntaxKind.TypeKeyword) whole = false;
      else if (clause && !clause.name && names && ts.isNamespaceImport(names)) whole = (node.moduleSpecifier as ts.StringLiteral).text !== "zod";
      else whole = !(clause && !clause.name && names && ts.isNamedImports(names) && typesOnly(names.elements));
    } else if (ts.isExportDeclaration(node) && isZod(node.moduleSpecifier)) {
      whole = !node.isTypeOnly && !(node.exportClause && ts.isNamedExports(node.exportClause) && typesOnly(node.exportClause.elements));
    } else if (ts.isImportEqualsDeclaration(node)) {
      whole = !node.isTypeOnly && ts.isExternalModuleReference(node.moduleReference) && isZod(node.moduleReference.expression);
    } else if (ts.isCallExpression(node)) {
      whole = (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText() === "require") && isZod(node.arguments[0]);
    }
    if (whole) found.push(node.getText());
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe("how Zod is imported (ADR 0137)", () => {
  it.each([
    'import * as z from "zod";',
    'import * as schema from "zod";',
    'import type { z } from "zod";',
    'import type z from "zod";',
    'import { type z } from "zod";',
    'export type { ZodType } from "zod";',
    'type Issue = import("zod").core.$ZodIssue;',
    'import { zodFieldErrors } from "./validate";',
    'const text = "zod";',
  ])("lets this pass: %s", (line) => {
    expect(wholeZod("a.ts", line)).toEqual([]);
  });

  it.each([
    'import { z } from "zod";',
    "import { z } from 'zod'",
    'import { ZodError, z as schema } from "zod";',
    'import { type ZodError, z } from "zod";',
    'import {\n  z,\n} from "zod";',
    'import z from "zod";',
    'import z, * as all from "zod";',
    'import { z } from "zod/v4";',
    'import * as z from "zod/v4";',
    'import * as z from "zod/mini";',
    'import "zod";',
    'export { z } from "zod";',
    'export * from "zod";',
    'export * as z from "zod";',
    'const ok = async () => (await import("zod")).z.email();',
    'const { z } = require("zod");',
    'import z = require("zod");',
  ])("names this: %s", (line) => {
    expect(wholeZod("a.ts", line)).toHaveLength(1);
  });

  it("the whole library is taken nowhere but in the last ones known; take a file off the list once it is right", () => {
    const files = FOLDERS.flatMap((folder) =>
      readdirSync(path.join(ROOT, folder), { recursive: true, encoding: "utf8" })
        .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
        .map((file) => `${folder}/${file.split(path.sep).join("/")}`),
    );
    expect(files.length).toBeGreaterThan(500);
    const found = files.map((file) => [file, wholeZod(file, readFileSync(path.join(ROOT, file), "utf8"))] as const).filter(([, places]) => places.length > 0);
    expect(Object.fromEntries(found)).toEqual(KNOWN);
  });
});
