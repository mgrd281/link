import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { DIRECTIONAL } from "../src/icons";
import { glyph, KNOWN, LUCIDE_DIRECTIONAL, NOT_MIRRORED, unsettled } from "./directional";

const root = path.resolve(import.meta.dirname, "../../..");
const sources = ["packages/ui/src", "apps/web/src"].flatMap((folder) =>
  readdirSync(path.join(root, folder), { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !/\.(test|spec)\./.test(file))
    .map((file) => path.join(folder, file)),
);

describe("DIRECTIONAL holds the directional glyphs the product draws", () => {
  it("knows every one that any file takes from lucide", () => {
    const missing: string[] = [];
    for (const file of sources) {
      for (const [, names = ""] of readFileSync(path.join(root, file), "utf8").matchAll(/(?:import|export) (?:type )?\{([^}]*)\} from "lucide-react"/g)) {
        for (const item of names.split(",")) {
          const name = item.trim().split(/\s+as\s+/)[0] ?? "";
          const reason = unsettled(name);
          if (reason) missing.push(`${file}: ${name} ${reason}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it("holds nothing else", () => {
    for (const Glyph of DIRECTIONAL) expect(KNOWN.has(Glyph), Glyph.displayName).toBe(true);
    for (const name of [...LUCIDE_DIRECTIONAL, ...NOT_MIRRORED]) expect(glyph(name), name).toBeDefined();
  });

  it("knows a glyph under each of its names", () => {
    // lucide's second names of glyphs in the list that no screen draws: a new screen with one of them must fail.
    for (const name of ["ListIndentIncrease", "ListIndentDecrease", "Indent", "Outdent", "AlignLeft", "AlignRight", "Text", "ArrowRightCircle", "ArrowLeftCircle", "ChevronRightCircle", "SquareArrowUpRightExit", "LucideReply", "ForwardIcon"])
      expect(unsettled(name), name).toContain("missing in DIRECTIONAL");
    // And of glyphs that are in the set: nothing to say.
    for (const name of ["ArrowRight", "ArrowRightIcon", "LucideArrowRight", "SidebarOpen", "SkipBack", "Trash2", "Calendar", "LucideIcon"]) expect(unsettled(name), name).toBeNull();
  });

  it("asks about every glyph with a direction in its name that nobody has placed", () => {
    for (const name of ["MoveUpRight", "ArrowRightFromLine", "ListTree", "ListStart", "ListEnd", "PanelLeftDashed", "MessageCircleReply", "PhoneForwarded", "SquareArrowRight"]) expect(unsettled(name), name).toContain("NOT_MIRRORED");
  });
});
