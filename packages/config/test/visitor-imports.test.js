import { ESLint, Linter } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";

import { createConfig } from "../eslint/index.js";
import { VISITOR_FOLDERS, visitorImportOptions, visitorRules } from "../eslint/visitor-imports.js";

const FILE = "src/features/moderation/report-form.tsx";
const lint = (code) =>
  new Linter({ configType: "flat" })
    .verify(
      code,
      [{ files: ["**/*.tsx"], languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } }, rules: visitorRules }],
      FILE,
    )
    .map((message) => message.message);

describe("pages strangers open never load the dashboard's code (H2.6)", () => {
  it.each(["@/features/app/form", "@/features/app", "../app/screen", "../../features/app/list", "../../app", "../../../app/form"])("refuses %s", (path) => {
    const later = [`const { TextArea } = await import("${path}");`, `const Screen = dynamic(() => import("${path}").then((part) => part.Screen));`, `void import(\`${path}\`);`];
    for (const code of [`import { TextArea } from "${path}";`, `export * from "${path}";`, `import type { Site } from "${path}";`, ...later]) {
      const messages = lint(code);
      expect(messages, code).toHaveLength(1);
      expect(messages[0]).toContain("@linkyo/ui or lib");
    }
  });

  // `@/app/…` is the folder of the routes, not the dashboard's code: the team's side of the reports takes a helper from there.
  it.each(["@/features/app-mode/use-app-mode", "@/features/apple", "../app-mode/app-mode", "@linkyo/ui", "@/lib/is-email", "@/app/api/admin/customers/username", "./app", "app"])("lets %s through", (path) => {
    for (const code of [`import { thing } from "${path}";`, `const { thing } = await import("${path}");`, `void import(\`${path}\`);`]) expect(lint(code), code).toEqual([]);
  });

  it("still bans the second glyph of a meaning in these folders", () => {
    expect(lint(`import { AlertTriangle } from "lucide-react";`)).toHaveLength(1);
  });

  it("is what the shared config says last for each of the folders, and for no other", async () => {
    const config = createConfig({ react: true, next: true, tsconfigRootDir: import.meta.dirname });
    const eslint = new ESLint({ overrideConfigFile: true, overrideConfig: config });
    const rulesFor = async (file) => (await eslint.calculateConfigForFile(file)).rules;
    const ruleFor = async (file) => (await rulesFor(file))["no-restricted-imports"];
    for (const folder of VISITOR_FOLDERS) {
      const inside = folder.replace("**/", "src/").replace("/**", "/deep/part.tsx");
      const [, options] = await ruleFor(inside);
      expect(options.patterns, inside).toHaveLength(1);
      expect(options.paths, inside).toEqual(visitorImportOptions.paths);
      expect((await rulesFor(inside))["no-restricted-syntax"].slice(1), inside).toEqual(visitorRules["no-restricted-syntax"].slice(1));
    }
    for (const file of ["src/features/app/form.tsx", "src/features/bookings/dashboard/list.tsx", "src/features/marketing/header.tsx"]) {
      const [, options] = await ruleFor(file);
      expect(options.patterns, file).toBeUndefined();
      expect(options.paths, file).toEqual(visitorImportOptions.paths);
      expect((await rulesFor(file))["no-restricted-syntax"], file).toBeUndefined();
    }
  });
});
