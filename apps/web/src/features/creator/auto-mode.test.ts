import { resolveCreatorTheme, TEMPLATE_IDS, type CreatorThemeConfig } from "@linkyo/tokens/creator";
import { describe, expect, it } from "vitest";

import { autoDark, autoFits, schemeColor, schemeOf, schemeStyle } from "./auto-mode";

const LTR = { rtlScript: false };
const themes = (config: CreatorThemeConfig, options = LTR) => ({ theme: resolveCreatorTheme(config, options), dark: autoDark(config, options) });

/** The declarations of the rule for the roots, by variable. */
function vars(css: string): Record<string, string> {
  const body = /\[style\*="--creator-bg:"\]\{([^}]*)\}/.exec(css)?.[1] ?? "";
  return Object.fromEntries(body.split(";").map((line) => [line.slice(0, line.indexOf(":")), line.slice(line.indexOf(":") + 1)]));
}

describe("a creator page that is dark in dark mode (D4 item 8)", () => {
  it("is offered for every design but Pulse and Laufbahn, whose heads are drawn for one mode", () => {
    const without = TEMPLATE_IDS.filter((template) => !autoFits(resolveCreatorTheme({ template }).layout));
    expect(without).toEqual(["pulse", "laufbahn"]);
  });

  it("has a dark twin only when the page's mode is auto and its design fits", () => {
    expect(autoDark({ template: "daylight", mode: "auto" }, LTR)?.palette).toEqual(resolveCreatorTheme({ template: "daylight", mode: "dark" }).palette);
    expect(autoDark({ template: "daylight", mode: "auto" }, { rtlScript: true })?.cssVars).toEqual(resolveCreatorTheme({ template: "daylight", mode: "dark" }, { rtlScript: true }).cssVars);
    for (const config of [{}, { template: "daylight" }, { template: "nocturne" }, { template: "daylight", mode: "light" }, { template: "daylight", mode: "dark" }, { template: "daylight", mode: "vivid" }] as const) expect(autoDark(config, LTR)).toBeNull();
    for (const template of ["pulse", "laufbahn"] as const) {
      expect(autoDark({ template, mode: "auto" }, LTR), template).toBeNull();
      // Stored all the same (an older switch, another design before): the page is the light one, for everybody.
      expect(resolveCreatorTheme({ template, mode: "auto" }), template).toEqual(resolveCreatorTheme({ template, mode: "light" }));
    }
  });

  it("puts the dark colours on by one rule for a screen in dark mode: only what differs, each with !important", () => {
    for (const template of TEMPLATE_IDS) {
      for (const rtlScript of [false, true]) {
        const { theme, dark } = themes({ template, mode: "auto" }, { rtlScript });
        const css = schemeStyle(theme, dark);
        if (!dark) {
          expect(css, template).toBe("");
          continue;
        }
        expect(css.startsWith(`@media screen and (prefers-color-scheme:dark){html{color-scheme:dark}html,body{background-color:${dark.palette.bg}}[style*="--creator-bg:"]{`), template).toBe(true);
        expect(css.endsWith("}}"), template).toBe(true);
        const set = vars(css);
        expect(set["--creator-bg"], template).toBe(`${dark.palette.bg} !important`);
        // With the rule on, a root carries exactly the dark theme: what the rule leaves out is the same in both.
        const after = Object.fromEntries(Object.entries(theme.cssVars).map(([name, value]) => [name, (set[name] ?? value).replace(" !important", "")]));
        expect(after, template).toEqual(dark.cssVars);
        for (const [name, value] of Object.entries(set)) {
          // The engine's hex colours and mixes of them: nothing that could close the rule or the style element.
          expect(value, `${template} ${name}`).toMatch(/^[#\w\s(),.%-]+ !important$/);
          expect(theme.cssVars[name as "--creator-bg"], `${template} ${name}`).not.toBe(dark.cssVars[name as "--creator-bg"]);
        }
      }
    }
  });

  it("carries a second colour's label over, and never one half of the pair", () => {
    const { theme, dark } = themes({ template: "daylight", mode: "auto", accent: "#000000", spot: "#D9F523" });
    expect(theme.cssVars["--creator-spot-fg"]).not.toBe(dark?.cssVars["--creator-spot-fg"]);
    const set = vars(schemeStyle(theme, dark));
    expect(set["--creator-spot-fg"]).toBe(`${dark?.cssVars["--creator-spot-fg"] ?? "?"} !important`);
    // A mid grey takes the black accent as its label in the light palette; in the dark one no label passes and there is
    // no spot. The light pair stays then: a fill under its own label reads the same on either ground.
    const grey = themes({ template: "daylight", mode: "auto", accent: "#000000", spot: "#7A7A7A" });
    expect(grey.theme.cssVars["--creator-spot"]).toBeDefined();
    expect(grey.dark?.cssVars["--creator-spot"]).toBeUndefined();
    expect(schemeStyle(grey.theme, grey.dark)).not.toContain("--creator-spot");
  });

  it("tells the browser both schemes, and a colour for each", () => {
    const auto = themes({ template: "daylight", mode: "auto" });
    expect(schemeOf(auto.theme, auto.dark)).toBe("light dark");
    expect(schemeColor(auto.theme, auto.dark)).toEqual([
      { media: "(prefers-color-scheme: light)", color: auto.theme.palette.bg },
      { media: "(prefers-color-scheme: dark)", color: auto.dark?.palette.bg },
    ]);
    // Without a dark twin: as every page did before.
    for (const [mode, scheme] of [["light", "light"], ["dark", "dark"], ["vivid", "dark"]] as const) {
      const { theme, dark } = themes({ template: "daylight", mode });
      expect(schemeOf(theme, dark)).toBe(scheme);
      expect(schemeColor(theme, dark)).toBe(theme.palette.bg);
      expect(schemeStyle(theme, dark)).toBe("");
    }
  });
});
