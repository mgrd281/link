import { ESLint, Linter } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";

import { createConfig } from "../eslint/index.js";
import { LUCIDE_ALIAS_SEVERITY } from "../eslint/lucide-aliases.js";
import { VISITOR_FOLDERS, visitorImportOptions } from "../eslint/visitor-imports.js";

const FILE = "src/features/moderation/report-form.tsx";
const lint = (code) =>
  new Linter({ configType: "flat" })
    .verify(
      code,
      [{ files: ["**/*.tsx"], languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } }, rules: { "no-restricted-imports": [LUCIDE_ALIAS_SEVERITY, visitorImportOptions] } }],
      FILE,
    )
    .map((message) => message.message);

describe("pages strangers open never load the dashboard's code (H2.6)", () => {
  it.each(["@/features/app/form", "@/features/app", "../app/screen", "../../features/app/list", "../../app", "../../../app/form"])("refuses %s", (path) => {
    for (const code of [`import { TextArea } from "${path}";`, `export * from "${path}";`, `import type { Site } from "${path}";`]) {
      const messages = lint(code);
      expect(messages, code).toHaveLength(1);
      expect(messages[0]).toContain("@linkyo/ui or lib");
    }
  });

  // `@/app/…` is the folder of the routes, not the dashboard's code: the team's side of the reports takes a helper from there.
  it.each(["@/features/app-mode/use-app-mode", "@/features/apple", "../app-mode/app-mode", "@linkyo/ui", "@/lib/is-email", "@/app/api/admin/customers/username", "./app", "app"])("lets %s through", (path) => {
    expect(lint(`import { thing } from "${path}";`)).toEqual([]);
  });

  it("still bans the second glyph of a meaning in these folders", () => {
    expect(lint(`import { AlertTriangle } from "lucide-react";`)).toHaveLength(1);
  });

  it("is what the shared config says last for each of the folders, and for no other", async () => {
    const config = createConfig({ react: true, next: true, tsconfigRootDir: import.meta.dirname });
    const eslint = new ESLint({ overrideConfigFile: true, overrideConfig: config });
    const ruleFor = async (file) => (await eslint.calculateConfigForFile(file)).rules["no-restricted-imports"];
    for (const folder of VISITOR_FOLDERS) {
      const inside = folder.replace("**/", "src/").replace("/**", "/deep/part.tsx");
      const [, options] = await ruleFor(inside);
      expect(options.patterns, inside).toHaveLength(1);
      expect(options.paths, inside).toEqual(visitorImportOptions.paths);
    }
    for (const file of ["src/features/app/form.tsx", "src/features/bookings/dashboard/list.tsx", "src/features/marketing/header.tsx"]) {
      const [, options] = await ruleFor(file);
      expect(options.patterns, file).toBeUndefined();
      expect(options.paths, file).toEqual(visitorImportOptions.paths);
    }
  });
});
