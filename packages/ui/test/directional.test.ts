import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// eslint-disable-next-line no-restricted-imports -- looks the glyphs up by name; draws nothing
import * as lucide from "lucide-react";
import { describe, expect, it } from "vitest";

import { DIRECTIONAL } from "../src/icons";
import { LUCIDE_DIRECTIONAL } from "./directional";

const root = path.resolve(import.meta.dirname, "../../..");
const sources = ["packages/ui/src", "apps/web/src"].flatMap((folder) =>
  readdirSync(path.join(root, folder), { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !/\.(test|spec)\./.test(file))
    .map((file) => path.join(folder, file)),
);
const glyph = (name: string) => (lucide as unknown as Record<string, lucide.LucideIcon | undefined>)[name];

describe("DIRECTIONAL holds the directional glyphs the product draws", () => {
  it("knows every one that any file takes from lucide", () => {
    const missing: string[] = [];
    for (const file of sources) {
      for (const [, names = ""] of readFileSync(path.join(root, file), "utf8").matchAll(/(?:import|export) (?:type )?\{([^}]*)\} from "lucide-react"/g)) {
        for (const item of names.split(",")) {
          const name = item.trim().split(/\s+as\s+/)[0]?.replace(/^Lucide|Icon$/g, "") ?? "";
          if (!(LUCIDE_DIRECTIONAL as readonly string[]).includes(name)) continue;
          const Glyph = glyph(name);
          if (!Glyph || !DIRECTIONAL.has(Glyph)) missing.push(`${file}: ${name}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it("holds nothing else", () => {
    const known = new Set(LUCIDE_DIRECTIONAL.map(glyph));
    for (const Glyph of DIRECTIONAL) expect(known.has(Glyph), Glyph.displayName).toBe(true);
  });
});
