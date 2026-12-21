/**
 * Every test in a real spec (`e2e/*-real*.spec.ts`) carries `@real`. CI picks these specs with `--grep @real` (the
 * real-e2e and real-e2e-bookings jobs, and the commands in the linkyo-bookings skill), so a test without the tag is
 * never run there, and nothing says so: `e2e/bookings-setup-real-app.spec.ts` ran nowhere until its describe and its
 * last test were tagged. A test counts as tagged when its own title, or the title of a describe around it, names
 * `@real`. The checker is proved on small sources first, then run on every real spec.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

const E2E = path.resolve(import.meta.dirname, "../../e2e");
const TAG = "@real";

/** The calls that declare a test or a group of tests (the hooks, `test.use`, `test.step` and `test.skip(cond)` do not). */
const TESTS = new Set(["test", "test.only", "test.skip", "test.fixme", "test.fail"]);
const DESCRIBES = new Set([
  "test.describe",
  "test.describe.only",
  "test.describe.skip",
  "test.describe.fixme",
  "test.describe.serial",
  "test.describe.serial.only",
  "test.describe.parallel",
  "test.describe.parallel.only",
]);

interface Declared {
  line: number;
  title: string;
  tagged: boolean;
}

const isTitle = (node: ts.Node | undefined): node is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | ts.TemplateExpression =>
  node !== undefined && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node));

const isBody = (node: ts.Node | undefined) => node !== undefined && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));

/** Every test a spec declares, and whether it is tagged (by its own title or a describe's). */
function declaredTests(file: string, text: string): Declared[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found: Declared[] = [];
  const visit = (node: ts.Node, inTagged: boolean) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(source);
      const [first] = node.arguments;
      const titled = isTitle(first) && node.arguments.slice(1).some(isBody);
      if (titled && DESCRIBES.has(callee)) {
        const tagged = inTagged || first.getText(source).includes(TAG);
        node.arguments.forEach((argument) => visit(argument, tagged));
        return;
      }
      if (titled && TESTS.has(callee)) {
        const title = first.getText(source);
        found.push({ line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, title, tagged: inTagged || title.includes(TAG) });
      }
    }
    node.forEachChild((child) => visit(child, inTagged));
  };
  visit(source, false);
  return found;
}

const untagged = (file: string, text: string) =>
  declaredTests(file, text)
    .filter((test) => !test.tagged)
    .map((test) => `${file}:${String(test.line)} ${test.title}`);

const realSpecs = () =>
  readdirSync(E2E)
    .filter((name) => /-real[a-z0-9-]*\.spec\.ts$/.test(name))
    .sort();

describe("the checker", () => {
  it("finds a test with no tag, at the top or in a describe without one", () => {
    const text = [
      'test.skip(!realEnabled, "Needs the stack.");',
      'test.describe("three set-ups", () => {',
      '  test.beforeEach(async () => {});',
      '  test("a coach", async ({ page }) => { await test.step("opens", async () => {}); });',
      "});",
      'test("not confirmed yet", async () => {});',
    ].join("\n");
    expect(untagged("e2e/x-real.spec.ts", text)).toEqual(['e2e/x-real.spec.ts:4 "a coach"', 'e2e/x-real.spec.ts:6 "not confirmed yet"']);
  });

  it("takes the tag from the test's own title or from any describe around it, template titles included", () => {
    const text = [
      "for (const mode of modes) {",
      "  test.describe(`the action, ${mode} @real`, () => {",
      '    test.describe("nested", () => { test("inside", async () => {}); });',
      "  });",
      "}",
      'test.describe.serial("plain", () => { test("own @real", async () => {}); });',
      'test("top @real", async () => {});',
    ].join("\n");
    expect(untagged("e2e/x-real.spec.ts", text)).toEqual([]);
    expect(declaredTests("e2e/x-real.spec.ts", text)).toHaveLength(3);
  });
});

describe("the real specs", () => {
  const files = realSpecs();

  it("are found, the bookings setup spec among them", () => {
    expect(files).toContain("bookings-setup-real-app.spec.ts");
    expect(files).toContain("analytics-real.spec.ts");
  });

  it.each(files)("%s: every test is tagged @real", (name) => {
    const text = readFileSync(path.join(E2E, name), "utf8");
    expect(declaredTests(`e2e/${name}`, text).length).toBeGreaterThan(0);
    expect(untagged(`e2e/${name}`, text)).toEqual([]);
  });
});
