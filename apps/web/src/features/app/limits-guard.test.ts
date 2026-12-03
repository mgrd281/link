/**
 * The caps of a gallery (50 photos) and an events block (100 dates) live in one place, `packages/blocks/src/rules.ts`
 * (ADR 0096), and are forward-only: lowering them would drop blocks from public pages. These static guards keep a
 * literal cap from coming back into the code that applies them:
 *
 * 1. The editors, the Add sheet, the ticket paste and the concept pages each read a cap from `@linkyo/blocks/rules`.
 * 2. No gallery or events `Repeater` has a numeric `max` (0, "no Add button of its own", is not a cap).
 * 3. No photos or shows are cut with a literal `slice(0, <n>)`, and no `: 24;` (the old cap) is left.
 * 4. The ticket paste has no `MAX_SHOWS` of its own and takes only types from `@linkyo/blocks`.
 * 5. App code takes the caps only from `@linkyo/blocks/rules`, never from the package's root.
 * 6. Picked photos are never prepared all at once (`Promise.all` over `prepareAndStore`): `prepareAll` takes them three
 *    at a time, so 50 photos do not end the tab on a phone.
 * 7. The live preview draws a memoized page from a deferred draft, with props that stay the same between drafts: a
 *    later prop is added to the memo's props, never computed inline (an inline object or function would draw the
 *    whole page on every keystroke again).
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(import.meta.dirname, "../..");
const CAPS = ["MAX_GALLERY_IMAGES", "MAX_EVENT_DATES"] as const;

/** The files that apply a cap (paths relative to src). */
const GUARDED = [
  "features/app/block-form.tsx",
  "features/app/gallery-fields.tsx",
  "features/app/add-sheet.tsx",
  "features/directions/editor/state.ts",
  "features/previews/stars.ts",
] as const;

/** Where picked photos are prepared in a batch. */
const BATCHES = ["features/app/add-sheet.tsx", "features/app/work-screen.tsx", "features/app/project-form.tsx", "features/app/gallery-fields.tsx"] as const;

interface Source {
  file: string;
  text: string;
  ast: ts.SourceFile;
}

const read = (file: string): Source => {
  const text = readFileSync(path.join(SRC, file), "utf8");
  return { file, text, ast: ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS) };
};

const walk = (node: ts.Node, visit: (node: ts.Node) => void) => {
  visit(node);
  node.forEachChild((child) => walk(child, visit));
};

/** Every non-test .ts/.tsx file under src. */
function appFiles(dir = SRC): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return appFiles(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path.relative(SRC, full)] : [];
  });
}

/** The names a file imports as values (not `import type`, not `type X`) from `module`. */
function valueImports(source: Source, module: string): string[] {
  return source.ast.statements.flatMap((statement) => {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.moduleSpecifier.text !== module) return [];
    const clause = statement.importClause;
    if (!clause || clause.phaseModifier === ts.SyntaxKind.TypeKeyword) return [];
    const named = clause.namedBindings && ts.isNamedImports(clause.namedBindings) ? clause.namedBindings.elements.filter((element) => !element.isTypeOnly).map((element) => element.name.text) : [];
    const namespace = clause.namedBindings && ts.isNamespaceImport(clause.namedBindings) ? [`* as ${clause.namedBindings.name.text}`] : [];
    return [...(clause.name ? [clause.name.text] : []), ...named, ...namespace];
  });
}

/** What a `Repeater` lists, from where it stands: a `case "gallery"`/`case "events"`, or a function named for one. */
function repeaterOf(node: ts.Node, file: string): "gallery" | "events" | "other" {
  if (file.endsWith("gallery-fields.tsx")) return "gallery";
  // A source file's parent is undefined at run time, though its type says otherwise.
  const up = (child: ts.Node): ts.Node | undefined => child.parent;
  for (let parent = up(node); parent; parent = up(parent)) {
    if (ts.isCaseClause(parent) && ts.isStringLiteral(parent.expression)) {
      if (parent.expression.text === "gallery") return "gallery";
      if (parent.expression.text === "events") return "events";
    }
    if (ts.isFunctionDeclaration(parent) && parent.name) {
      if (parent.name.text.startsWith("Gallery")) return "gallery";
      if (parent.name.text.startsWith("Events")) return "events";
    }
  }
  return "other";
}

interface RepeaterUse {
  file: string;
  line: number;
  of: "gallery" | "events" | "other";
  /** The `max` attribute's code, e.g. "MAX_EVENT_DATES" or "50"; null without one. */
  max: string | null;
}

function repeaters(source: Source): RepeaterUse[] {
  const found: RepeaterUse[] = [];
  walk(source.ast, (node) => {
    if (!ts.isJsxOpeningElement(node) && !ts.isJsxSelfClosingElement(node)) return;
    if (node.tagName.getText(source.ast) !== "Repeater") return;
    const max = node.attributes.properties.find((attribute): attribute is ts.JsxAttribute => ts.isJsxAttribute(attribute) && attribute.name.getText(source.ast) === "max");
    const value = max?.initializer && ts.isJsxExpression(max.initializer) ? (max.initializer.expression?.getText(source.ast) ?? null) : (max?.initializer?.getText(source.ast) ?? null);
    found.push({ file: source.file, line: source.ast.getLineAndCharacterOfPosition(node.getStart(source.ast)).line + 1, of: repeaterOf(node, source.file), max: value });
  });
  return found;
}

/** Collections of photos or shows, by the name they go by. */
const LISTS = /\b(images|photos|pictures|gallery|shows|tickets|items|dates|events|files)\b/i;

/** `<list>.slice(0, <number>)` calls on photos or shows: a literal cap. */
function literalSlices(source: Source): string[] {
  const found: string[] = [];
  walk(source.ast, (node) => {
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression) || node.expression.name.text !== "slice") return;
    const [start, end] = node.arguments;
    if (!start || !end || !ts.isNumericLiteral(start) || start.text !== "0" || !ts.isNumericLiteral(end)) return;
    const list = node.expression.expression.getText(source.ast);
    if (LISTS.test(list)) found.push(`${source.file}: ${node.getText(source.ast)}`);
  });
  return found;
}

/** `Promise.all(...)` calls whose argument prepares pictures one each (`prepareAndStore`). */
function preparedAtOnce(source: Source): string[] {
  const found: string[] = [];
  walk(source.ast, (node) => {
    if (!ts.isCallExpression(node) || node.expression.getText(source.ast) !== "Promise.all") return;
    if (node.arguments.some((argument) => /\bprepare(AndStore|Image)\b/.test(argument.getText(source.ast)))) found.push(`${source.file}: ${node.getText(source.ast).slice(0, 120)}`);
  });
  return found;
}

const guarded = GUARDED.map(read);

describe("the caps of a gallery and an events block (ADR 0096)", () => {
  it("are read from @linkyo/blocks/rules wherever they are applied", () => {
    for (const source of guarded) {
      const used = CAPS.filter((cap) => new RegExp(`\\b${cap}\\b`).test(source.text));
      expect(used, source.file).not.toEqual([]);
      const imported = valueImports(source, "@linkyo/blocks/rules");
      for (const cap of used) expect(imported, `${source.file} imports ${cap} from @linkyo/blocks/rules`).toContain(cap);
    }
  });

  it("are never a number on a gallery's or an events block's list", () => {
    const all = guarded.flatMap(repeaters);
    const capped = all.filter((use) => use.of !== "other");
    // The guard finds the lists it guards: the gallery form's photos and the events form's shows.
    expect(capped.filter((use) => use.of === "gallery").length).toBeGreaterThan(0);
    expect(capped.find((use) => use.of === "events" && use.file.endsWith("block-form.tsx"))?.max).toBe("MAX_EVENT_DATES");
    const numeric = capped.filter((use) => use.max !== null && /^\d+$/.test(use.max) && Number(use.max) > 0);
    expect(numeric.map((use) => `${use.file}:${String(use.line)} max={${use.max ?? ""}}`)).toEqual([]);
  });

  it("never cut photos or shows with a literal number, and the old 24 is gone", () => {
    expect(guarded.flatMap(literalSlices)).toEqual([]);
    expect(guarded.filter((source) => /:\s*24;/.test(source.text)).map((source) => source.file)).toEqual([]);
  });

  it("leave the ticket paste no cap of its own and no values from the package root", () => {
    const state = guarded.find((source) => source.file.endsWith("editor/state.ts"));
    expect(state?.text).not.toMatch(/\bMAX_SHOWS\b/);
    expect(state ? valueImports(state, "@linkyo/blocks") : ["missing"]).toEqual([]);
  });

  it("are imported only from @linkyo/blocks/rules anywhere in the app", () => {
    const wrong = appFiles()
      .map(read)
      .filter((source) => valueImports(source, "@linkyo/blocks").some((name) => (CAPS as readonly string[]).includes(name)))
      .map((source) => source.file);
    expect(wrong).toEqual([]);
  });
});

describe("photos picked in a batch (ADR 0096)", () => {
  it("are prepared three at a time through prepareAll, never all at once", () => {
    const sources = BATCHES.map(read);
    expect(sources.flatMap(preparedAtOnce)).toEqual([]);
    for (const source of sources) expect(valueImports(source, "./images"), source.file).toContain("prepareAll");
  });

  it("finds a batch prepared all at once (the guard is not blind)", () => {
    const old = `const images = await Promise.all(files.slice(0, cap).map((file) => prepareAndStore(file, "photo", owner)));`;
    const source = { file: "old.ts", text: old, ast: ts.createSourceFile("old.ts", old, ts.ScriptTarget.Latest, true) };
    expect(preparedAtOnce(source)).toHaveLength(1);
    const sliced = `const take = photos.slice(0, 24); const shows = tickets.slice(0, 50); const day = new Date().toISOString().slice(0, 10);`;
    expect(literalSlices({ file: "old.ts", text: sliced, ast: ts.createSourceFile("old.ts", sliced, ts.ScriptTarget.Latest, true) })).toHaveLength(2);
    const form = `function form(block) { switch (block.type) { case "gallery": return <Repeater items={block.images} max={24} />; case "socials": return <Repeater items={block.items} max={12} />; } }`;
    const uses = repeaters({ file: "old.tsx", text: form, ast: ts.createSourceFile("old.tsx", form, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX) });
    expect(uses.map((use) => [use.of, use.max])).toEqual([
      ["gallery", "24"],
      ["other", "12"],
    ]);
  });
});

describe("the live preview (ADR 0096)", () => {
  const preview = read("features/app/preview.tsx");

  it("draws a memoized page from the deferred draft", () => {
    expect(preview.text).toMatch(/const PreviewPage = memo\(PosterRenderer\);/);
    expect(preview.text).toMatch(/const page = useDeferredValue\(previewPage\);/);
  });

  it("hands it only stable props: names and constants, never an object, a function or a call made inline", () => {
    const uses: ts.JsxAttributes[] = [];
    walk(preview.ast, (node) => {
      if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && node.tagName.getText(preview.ast) === "PreviewPage") uses.push(node.attributes);
    });
    expect(uses).toHaveLength(1);
    const props = uses.flatMap((attributes) => attributes.properties);
    const inline = props.filter((prop) => {
      if (!ts.isJsxAttribute(prop)) return true;
      const value = prop.initializer;
      if (!value || ts.isStringLiteral(value)) return false;
      return !(ts.isJsxExpression(value) && value.expression && ts.isIdentifier(value.expression));
    });
    expect(inline.map((prop) => prop.getText(preview.ast))).toEqual([]);
    expect(props.map((prop) => prop.getText(preview.ast))).toContain("page={page}");
  });

  it("looks for the edited block in the page it drew, not in the latest draft", () => {
    const keyed: string[] = [];
    walk(preview.ast, (node) => {
      if (!ts.isCallExpression(node) || node.expression.getText(preview.ast) !== "useEffect") return;
      const deps = node.arguments[1];
      if (deps && ts.isArrayLiteralExpression(deps)) keyed.push(deps.getText(preview.ast));
    });
    expect(keyed).toContain("[editingId, page]");
    expect(keyed.filter((deps) => /\bpreviewPage\b/.test(deps))).toEqual([]);
  });
});
