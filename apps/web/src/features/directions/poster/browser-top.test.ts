import { NO_IMAGE } from "@linkyo/blocks";
import { tokens } from "@linkyo/tokens";
import { resolveCreatorTheme, TEMPLATE_IDS } from "@linkyo/tokens/creator";
import { describe, expect, it } from "vitest";

import { autoDark, schemeStyle } from "@/features/creator/auto-mode";

import { browserThemeColor, heroTop, rootBackground } from "./browser-top";

// The browser's top area over a creator page (fictional profiles only): Laufbahn's head is ink at every
// width (ADR 0069 round 6), so the top is ink there; every other template keeps the page's colour.

const picture = { hero: { src: "sample:mila-hero", alt: "Ein Beispielbild" }, avatar: { src: NO_IMAGE, alt: "" } };
const initials = { hero: undefined, avatar: { src: NO_IMAGE, alt: "" } };
const portraitOnly = { hero: undefined, avatar: { src: "sample:mila-hero", alt: "Ein Beispielporträt" } };

describe("the browser's top area over a Laufbahn page", () => {
  for (const mode of ["light", "dark"] as const) {
    const theme = resolveCreatorTheme({ template: "laufbahn", mode });

    it(`takes the head's ink at every width, with a picture or without one (${mode})`, () => {
      expect(theme.layout.hero).toBe("bleed");
      expect(theme.layout.headings).toBe("signpost");
      for (const profile of [picture, portraitOnly, initials]) {
        expect(heroTop(profile, theme)).toBe(tokens.color.ink);
        // No media query any more: the head is ink on phones and on the wide canvas alike.
        expect(browserThemeColor(profile, theme)).toBe(tokens.color.ink);
        // Safari 26 tints from the document's background: ink, as the head and the Kontakt band are.
        expect(rootBackground(profile, theme)).toBe(`html,body{background-color:${tokens.color.ink}}`);
      }
    });
  }

  it("keeps ink whatever accent the owner picked (Sevag's ink-black look, as a fictional theme)", () => {
    const theme = resolveCreatorTheme({ template: "laufbahn", mode: "light", accent: tokens.color.ink, tint: 0 });
    expect(heroTop(initials, theme)).toBe(tokens.color.ink);
    expect(heroTop(picture, theme)).toBe(tokens.color.ink);
  });
});

describe("every other template", () => {
  it("keeps the page's own colour at the top, exactly as before", () => {
    const others = TEMPLATE_IDS.filter((id) => resolveCreatorTheme({ template: id }).layout.hero !== "bleed");
    expect(others).toContain("werkbogen");
    expect(others).not.toContain("laufbahn");
    for (const template of others) {
      const theme = resolveCreatorTheme({ template });
      for (const profile of [picture, initials]) {
        expect(heroTop(profile, theme), template).toBeNull();
        expect(browserThemeColor(profile, theme), template).toBe(theme.palette.bg);
        expect(rootBackground(profile, theme), template).toBe(`html,body{background-color:${theme.palette.bg}}`);
      }
    }
  });
});

describe("a page that is dark in dark mode (D4 item 8)", () => {
  const config = { template: "daylight", mode: "auto" } as const;
  const theme = resolveCreatorTheme(config);
  const dark = autoDark(config, { rtlScript: false });
  const top = "#D8C4B0";
  const photo = { ...picture, hero: { ...picture.hero, top } };

  it("gives the browser's top area the page's colour of each scheme", () => {
    expect(browserThemeColor(picture, theme, dark)).toEqual([
      { media: "(prefers-color-scheme: light)", color: theme.palette.bg },
      { media: "(prefers-color-scheme: dark)", color: dark?.palette.bg },
    ]);
    expect(rootBackground(picture, theme, dark)).toBe(`html,body{background-color:${theme.palette.bg}}${schemeStyle(theme, dark)}`);
  });

  it("keeps a portrait photo's own colour on a phone in both, and the page's two colours from layout.prose", () => {
    const [phone, light, night, ...rest] = browserThemeColor(photo, theme, dark) as { media: string; color: string }[];
    expect(phone).toEqual({ media: `(max-width: ${String(tokens.layout.prose - 0.02)}px)`, color: top });
    expect(light).toEqual({ media: `(min-width: ${String(tokens.layout.prose)}px) and (prefers-color-scheme: light)`, color: theme.palette.bg });
    expect(night).toEqual({ media: `(min-width: ${String(tokens.layout.prose)}px) and (prefers-color-scheme: dark)`, color: dark?.palette.bg });
    expect(rest).toEqual([]);
    // The photo's colour comes last: the page's dark ground must not take its place on a phone.
    const css = rootBackground(photo, theme, dark);
    expect(css.endsWith(`{html,body{background-color:${top}}}`)).toBe(true);
    expect(css.indexOf("prefers-color-scheme")).toBeLessThan(css.indexOf(top));
  });

  it("says nothing new without a dark twin", () => {
    for (const template of TEMPLATE_IDS) {
      const plain = resolveCreatorTheme({ template });
      for (const profile of [photo, picture, initials]) {
        expect(browserThemeColor(profile, plain, null), template).toEqual(browserThemeColor(profile, plain));
        expect(rootBackground(profile, plain, null), template).toBe(rootBackground(profile, plain));
        expect(rootBackground(profile, plain), template).not.toContain("prefers-color-scheme");
      }
    }
  });
});
