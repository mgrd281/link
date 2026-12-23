import { colorSchemeOf, resolveCreatorTheme, type CreatorThemeConfig, type HeroStyle, type ResolvedCreatorTheme } from "@linkyo/tokens/creator";
import type { Viewport } from "next";

/**
 * A creator page that is dark in dark mode (D4 item 8), when its owner switched it on (`theme.mode: "auto"`): the page
 * is drawn in its light palette, and one CSS rule puts the dark palette of the same look on it for a visitor whose
 * device is set to dark. No script and nothing read from the request, so the cached page serves both.
 *
 * Without a dark twin (`dark` null: any other mode, or a design it does not fit) every function here answers what the
 * pages said before.
 */

/** A design whose head is not drawn for one mode only: not Pulse (duotone) and Laufbahn (its head is ink in both). */
export const autoFits = (layout: { hero: HeroStyle }): boolean => layout.hero !== "duotone" && layout.hero !== "bleed";

/** The dark twin of a page: `config` resolved with mode "dark". Null unless its mode is "auto" and the design fits. */
export function autoDark(config: CreatorThemeConfig, options: { rtlScript: boolean }): ResolvedCreatorTheme | null {
  if (config.mode !== "auto") return null;
  const dark = resolveCreatorTheme({ ...config, mode: "dark" }, options);
  return autoFits(dark.layout) ? dark : null;
}

/**
 * The rule that puts it on: only the variables that differ from the light theme. "" for null.
 *
 * - `[style*="--creator-bg:"]` is every root that carries a theme (the page, its imprint, the QR code, the media kit, the
 *   booking flow): `themeStyle()` writes the colours inline, which is also why each declaration is `!important`.
 * - `screen`: paper stays light, as the inline colours are (and features/media-kit/paper.ts prints them).
 * - The values are the theme engine's (hex colours and mixes of them), never the creator's text.
 */
export function schemeStyle(theme: ResolvedCreatorTheme, dark: ResolvedCreatorTheme | null): string {
  if (!dark) return "";
  const light: Readonly<Record<string, string | undefined>> = theme.cssVars;
  const colours = Object.entries(dark.cssVars).flatMap(([name, value]) => (light[name] === value ? [] : [`${name}:${value} !important`]));
  return `@media screen and (prefers-color-scheme:dark){html{color-scheme:dark}html,body{background-color:${dark.palette.bg}}[style*="--creator-bg:"]{${colours.join(";")}}}`;
}

/** `color-scheme` for the viewport. */
export function schemeOf(theme: ResolvedCreatorTheme, dark: ResolvedCreatorTheme | null): "light" | "dark" | "light dark" {
  return dark ? "light dark" : colorSchemeOf(theme.palette.mode);
}

/** `theme-color`: the page's colour, or one for each scheme. */
export function schemeColor(theme: ResolvedCreatorTheme, dark: ResolvedCreatorTheme | null): NonNullable<Viewport["themeColor"]> {
  if (!dark) return theme.palette.bg;
  return [
    { media: "(prefers-color-scheme: light)", color: theme.palette.bg },
    { media: "(prefers-color-scheme: dark)", color: dark.palette.bg },
  ];
}
