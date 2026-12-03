/**
 * The team area stays teal (CLAUDE.md, ADR 0062): only the creator dashboard is black and grey, and it
 * gets that palette from `data-console`. The shared UI kit goes into both shells, so this reverse guard
 * keeps the marker out of the team console and out of the kit (critique 32). The dashboard's own rules
 * are in features/app/console-guard.test.ts.
 *
 * One opt-in exception (ADR 0098): the kit's `consoleSurface` (lib/console-surface.ts) gives a confirmation
 * dialog or the toasts the marker when their caller passes `console`, for "View my page", which has no
 * dashboard frame. The kit never sets it on its own, and the team area, the design system and the
 * prototypes never pass the prop.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(import.meta.dirname, "../..");
const UI = path.resolve(SRC, "../../../packages/ui/src");
/** The kit's only file that may name the marker: the helper behind the `console` prop (ADR 0098). */
const UI_OPT_IN = path.join(UI, "lib/console-surface.ts");
/** The layouts that mount `Providers` (and with it the Toaster) for a part of Linkyo that is not the dashboard. */
const TEAL_LAYOUTS = ["app/[locale]/admin/layout.tsx", "app/[locale]/design/layout.tsx", "app/[locale]/directions/layout.tsx"];

/** Every .ts and .tsx file under a folder (tests included: a test that renders the marker is a smell too). */
function files(root: string): string[] {
  return readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.(ts|tsx)$/.test(file))
    .map((file) => path.join(root, file));
}

/** Lines that set the marker: an attribute, a prop, a selector or a dataset key. */
function markers(file: string): string[] {
  return readFileSync(file, "utf8")
    .split("\n")
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => /data-console|dataset\.console|\bconsole\s*:\s*["'](frame|local)["']/.test(line))
    .map(({ line, index }) => `${path.relative(SRC, file)}:${String(index + 1)}: ${line.trim()}`);
}

/** JSX attributes named `console` (the kit's opt-in to the dashboard's palette), as "file:line <Component console>". */
function consoleProps(file: string): string[] {
  const text = readFileSync(file, "utf8");
  const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxAttribute(node) && node.name.getText(ast) === "console") {
      const line = ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1;
      found.push(`${path.relative(SRC, file)}:${String(line)}: <${node.parent.parent.tagName.getText(ast)} console>`);
    }
    node.forEachChild(visit);
  };
  visit(ast);
  return found;
}

describe("the team area stays teal", () => {
  const roots = [path.join(SRC, "features/admin"), path.join(SRC, "app/[locale]/admin")];

  it("reads real folders (the guard would pass on nothing)", () => {
    for (const root of roots) expect(files(root).length, root).toBeGreaterThan(0);
    expect(files(UI).length).toBeGreaterThan(0);
  });

  it("never sets data-console under features/admin or app/[locale]/admin", () => {
    expect(roots.flatMap((root) => files(root).flatMap(markers))).toEqual([]);
  });

  it("keeps the marker out of the shared UI kit, which both shells use, but for its opt-in helper", () => {
    expect(
      files(UI)
        .filter((file) => file !== UI_OPT_IN)
        .flatMap(markers),
    ).toEqual([]);
    // The exception is still needed (otherwise drop it).
    expect(markers(UI_OPT_IN)).not.toEqual([]);
  });

  it("never opts a surface of the team area, the design system or the prototypes into the dashboard's palette", () => {
    const teal = [...roots.flatMap(files), ...TEAL_LAYOUTS.map((file) => path.join(SRC, file))];
    expect(teal.flatMap(consoleProps)).toEqual([]);
    // The probe finds the prop where the dashboard does pass it.
    expect(consoleProps(path.join(SRC, "app/[locale]/app/layout.tsx"))).toEqual([expect.stringContaining("<Providers console>")]);
  });

  it("catches the marker in every form it takes", () => {
    const probe = (text: string) => /data-console|dataset\.console|\bconsole\s*:\s*["'](frame|local)["']/.test(text);
    expect(probe('<div data-console="frame">')).toBe(true);
    expect(probe('{ "data-console": "local" }')).toBe(true);
    expect(probe("root.dataset.console = 'frame'")).toBe(true);
    expect(probe("console.warn('x')")).toBe(false);
  });
});
