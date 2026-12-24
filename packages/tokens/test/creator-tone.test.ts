import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { contrastRatio } from "../src/creator/color";
import { AA_UI, accentPassesOnSurface, auditPalette } from "../src/creator/palette";
import { TEMPLATE_IDS } from "../src/creator/templates";
import { resolveCreatorTheme } from "../src/creator/theme";
import { creatorTokens } from "../src/generated/creator-tokens";
import { tokens } from "../src/generated/tokens";

/**
 * The creator tone (D2.1.6, ADR 0127): the kit draws booking pieces on creator pages with the roles the
 * theme engine emits. A chosen day, time or card is an accent fill on a surface tile, so the palette
 * guarantee covers accent/surface: 3:1 on its own, or a 2 px creator-fg edge (`--creator-accent-edge`).
 */
const MODES = ["light", "dark", "vivid"] as const;

describe("the creator tone", () => {
  it("holds the guarantee for all 17 templates in light, dark and vivid, in both scripts", () => {
    expect(TEMPLATE_IDS).toHaveLength(17);
    const edges: string[] = [];
    for (const template of TEMPLATE_IDS) {
      for (const mode of MODES) {
        for (const rtlScript of [false, true]) {
          const theme = resolveCreatorTheme({ template, mode }, { rtlScript });
          const p = theme.palette;
          const name = `${template} ${mode} ${rtlScript ? "rtl" : "ltr"}`;
          const failed = auditPalette(p).filter((check) => !check.pass);
          expect(failed, name).toEqual([]);
          const accentSurface = auditPalette(p).find((check) => check.pair === "accent/surface");
          expect(accentSurface, name).toBeDefined();
          // The edge is the accent where it stands off the surface, creator-fg where it does not.
          expect(p.accentEdge, name).toBe(accentPassesOnSurface(p) ? p.accent : p.fg);
          expect(contrastRatio(p.accentEdge, p.surface), name).toBeGreaterThanOrEqual(AA_UI);
          expect(theme.cssVars["--creator-accent-edge"], name).toBe(p.accentEdge);
          if (!accentPassesOnSurface(p)) {
            expect(accentSurface?.fallback, name).toBe("fg-edge");
            if (!rtlScript) edges.push(`${template} ${mode}`);
          }
        }
      }
    }
    // Today only Laufbahn in dark mode needs the edge (its blue on the dark tile, 2.79:1).
    expect(edges).toEqual(["laufbahn dark"]);
  });

  it("an arbitrary accent gets an edge only when it needs one", () => {
    // A mid grey accent on a light page: too close to the white tile.
    const grey = resolveCreatorTheme({ template: "daylight", accent: "#BDBDBD" }).palette;
    expect(contrastRatio(grey.accent, grey.surface) >= AA_UI ? grey.accent : grey.fg).toBe(grey.accentEdge);
    expect(contrastRatio(grey.accentEdge, grey.surface)).toBeGreaterThanOrEqual(AA_UI);
  });

  it("reaches pages as a Tailwind colour (border-creator-accent-edge)", () => {
    const css = readFileSync(path.join(import.meta.dirname, "../dist/tailwind/theme.css"), "utf8");
    expect(css).toContain("--color-creator-accent-edge: var(--creator-accent-edge);");
  });

  it("pins the creator page type scale on every creator root, where the product's roles changed", () => {
    const vars = resolveCreatorTheme({ template: "nocturne" }).cssVars;
    expect(creatorTokens.text).toEqual({ h1: 36, h2: 28, display: 56, bodyLineHeight: 1.55, smallWeight: 500 });
    expect(vars["--text-h1"]).toBe("2.25rem");
    expect(vars["--text-h2"]).toBe("1.75rem");
    expect(vars["--text-display"]).toBe("3.5rem");
    expect(vars["--text-body--line-height"]).toBe("1.55");
    expect(vars["--text-small--font-weight"]).toBe("500");
    expect(vars["--wrap-heading"]).toBe("wrap");
    expect(vars["--wrap-paragraph"]).toBe("wrap");
    // The product's roles moved (fluid sizes, body 1.5, small 400): the pins are what creator pages had.
    expect(tokens.text.h1.fluid).toBeDefined();
    expect(tokens.text.body.lineHeight).not.toBe(creatorTokens.text.bodyLineHeight);
    expect(tokens.text.small.fontWeight).not.toBe(creatorTokens.text.smallWeight);
  });
});
