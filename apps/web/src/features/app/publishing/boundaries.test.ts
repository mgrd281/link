/**
 * The publish sheet and the diff it lists load only when the sheet first opens (ADR 0098, §11): the dashboard's first
 * load carries the publishing context, the buttons and the panel, never the sheet. Home's offer and what the controls
 * do (actions.ts, with its toasts) load the same way. The Settings switch and the strip of "View my page" belong to
 * their own screens' chunks. This reads the code, so it holds for every build.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(import.meta.dirname, "../../..");

interface Import {
  file: string;
  specifier: string;
  /** `import("…")`, not a static import. */
  dynamic: boolean;
  typeOnly: boolean;
}

/** Every import of every source file under src (tests aside), resolved to a path under src where it is one of ours. */
function imports(): Import[] {
  const found: Import[] = [];
  const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith(".d.ts"));
  for (const name of files) {
    const file = name.split(path.sep).join("/");
    const text = readFileSync(path.join(SRC, file), "utf8");
    if (!["publish-sheet", "publishing/diff", "./diff", "manual-switch", "preview-strip", "visibility-screen", "publishing-screen", "publishing-intro", "intro-card", "intro-done", "/actions", "/outcome"].some((name) => text.includes(name))) continue;
    const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const resolve = (specifier: string) =>
      specifier.startsWith("@/") ? specifier.slice(2) : specifier.startsWith(".") ? path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier)) : specifier;
    const visit = (node: ts.Node) => {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        found.push({ file, specifier: resolve(node.moduleSpecifier.text), dynamic: false, typeOnly: node.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword });
      } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        found.push({ file, specifier: resolve(node.moduleSpecifier.text), dynamic: false, typeOnly: node.isTypeOnly });
      } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const [argument] = node.arguments;
        if (argument && ts.isStringLiteral(argument)) found.push({ file, specifier: resolve(argument.text), dynamic: true, typeOnly: false });
      }
      node.forEachChild(visit);
    };
    visit(ast);
  }
  return found;
}

describe("the publish sheet's lazy boundary (ADR 0098)", () => {
  const all = imports();
  const of = (target: string) => all.filter((entry) => entry.specifier === target && !entry.typeOnly);

  it("reaches publish-sheet.tsx only through publish-sheet-lazy.tsx, as a dynamic import", () => {
    const sheet = of("features/app/publishing/publish-sheet");
    expect(sheet.map(({ file, dynamic }) => ({ file, dynamic }))).toEqual([{ file: "features/app/publishing/publish-sheet-lazy.tsx", dynamic: true }]);
    expect(readFileSync(path.join(SRC, "features/app/publishing/publish-sheet-lazy.tsx"), "utf8")).toMatch(/from "next\/dynamic"[\s\S]*\{ ssr: false \}/);
  });

  it("loads the diff only with the sheet", () => {
    expect(of("features/publishing/diff").map(({ file }) => file)).toEqual(["features/app/publishing/publish-sheet.tsx"]);
  });

  it("loads the Settings switch only with Settings › Veröffentlichen, and the strip only with View my page", () => {
    expect(of("features/app/publishing/manual-switch").map(({ file }) => file)).toEqual(["features/app/settings/publishing-screen.tsx"]);
    expect(of("features/app/settings/publishing-screen").map(({ file }) => file)).toEqual(["app/[locale]/app/(shell)/settings/publishing/page.tsx"]);
    expect(of("features/app/publishing/preview-strip").map(({ file }) => file)).toEqual(["features/app/own-page-screen.tsx"]);
  });

  it("keeps Settings › Sichtbarkeit out of the switch, the media kit's editor and the list of Settings (SwitchRow and the row's word have their own modules)", () => {
    // The switch imported the row from the screen that imports the switch, and the media kit's editor carried both; the
    // list of Settings loaded the whole screen for one word (visibility-value.tsx).
    expect(of("features/app/settings/visibility-screen").map(({ file }) => file).sort()).toEqual(["app/[locale]/app/(shell)/settings/visibility/page.tsx"]);
  });

  it("loads Home's offer in its own chunk; the wrapper and Settings' switch need only its small helpers", () => {
    const intro = of("features/app/publishing/publishing-intro").map(({ file, dynamic }) => ({ file, dynamic }));
    expect(intro).toEqual([{ file: "features/app/publishing/publishing-intro-lazy.tsx", dynamic: true }]);
    // What the wrapper decides with, and the placeholder it shows while the chunk loads, carry no actions.
    for (const helper of ["intro-done", "intro-card"]) {
      expect(of(`features/app/publishing/${helper}`).every(({ dynamic }) => !dynamic), helper).toBe(true);
    }
    expect(all.filter(({ file }) => file === "features/app/publishing/intro-card.tsx" || file === "features/app/publishing/intro-done.ts").map(({ specifier }) => specifier)).not.toContain(
      "features/app/publishing/actions",
    );
  });

  it("keeps what publishing does (actions.ts, its toasts and the discard) out of the first load", () => {
    expect(of("features/app/publishing/actions").map(({ file }) => file).sort()).toEqual([
      "features/app/publishing/manual-switch.tsx",
      "features/app/publishing/publish-sheet.tsx",
      "features/app/publishing/publishing-intro.tsx",
    ]);
    expect(of("features/app/publishing/outcome").map(({ file }) => file)).toEqual(["features/app/publishing/actions.ts"]);
  });

  it("finds the imports it guards (the probe would pass on nothing)", () => {
    expect(of("features/app/publishing/publish-sheet-lazy").map(({ file }) => file)).toEqual(["features/app/publishing/publishing-context.tsx"]);
  });
});

describe("the glyph of publishing", () => {
  it("is the settings row's on every button that publishes: an arrow up reads as sharing or uploading", () => {
    const read = (file: string) => readFileSync(path.join(SRC, "features/app", file), "utf8");
    expect(read("settings-screen.tsx")).toMatch(/icon=\{icons\.live\}\s+title=\{t\("panes\.publishing"\)\}/);
    for (const file of ["publishing/publish-button.tsx", "publishing/publish-panel.tsx"]) {
      expect(read(file), file).toContain("icons.live");
      expect(read(file), file).not.toMatch(/icons\.(?:upload|share)\b/);
    }
  });
});
