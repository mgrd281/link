import { resolveCreatorTheme, type CreatorThemeConfig, type ResolvedCreatorTheme } from "@linkyo/tokens/creator";
import raw from "@linkyo/tokens/tokens.json";

/** Keep the server-rendered canvas, browser chrome and sticky header on the same paper.
 * The photograph still supplies the colour at the very top of the phone. */
export function resolvePreviewTheme(slug: string, config: CreatorThemeConfig, locale: string): ResolvedCreatorTheme {
  const theme = resolveCreatorTheme(config, { rtlScript: locale === "ar" });
  if (slug !== "chilimassage") return theme;

  const { ivory, pine, sage, champagne } = raw.creator.chili;
  const palette = {
    ...theme.palette,
    bg: ivory.$value,
    surface2: sage.$value,
    accent: pine.$value,
    accentText: pine.$value,
    accentFg: ivory.$value,
    accentEdge: pine.$value,
  };
  return {
    ...theme,
    palette,
    cssVars: {
      ...theme.cssVars,
      "--creator-bg": palette.bg,
      "--creator-surface-2": palette.surface2,
      "--creator-accent": palette.accent,
      "--creator-accent-text": palette.accentText,
      "--creator-accent-fg": palette.accentFg,
      "--creator-accent-edge": palette.accentEdge,
      "--creator-champagne": champagne.$value,
      // Keep the original sand palette behind the portrait, independently of the studio canvas.
      "--creator-portrait-bg": theme.palette.bg,
      "--creator-portrait-ink": theme.palette.accent,
    },
  };
}
