import type { Page } from "@linkyo/blocks";
import { tokens } from "@linkyo/tokens";
import type { ResolvedCreatorTheme } from "@linkyo/tokens/creator";
import type { Viewport } from "next";

/**
 * The browser's own top area (the status bar, Safari's and Chrome's bars) over a creator page.
 *
 * Browsers tint it from the page: `theme-color` where they read it, and Safari 26 from the page's
 * background (html, body) at the top. Most heroes open on the page's own ground, so the page colour is
 * right. Laufbahn (the bleed hero, ADR 0069 round 6) opens with its head on ink at every width, with
 * or without a picture, and closes with its Kontakt band on ink: there the top is ink, at every width.
 * The page between keeps its own ground: the page's root paints `bg-creator-bg` over the body.
 */

/** The colour at the top of the page when it is not the page's own, else null. */
export function heroTop(_profile: Pick<Page["profile"], "hero" | "avatar">, theme: ResolvedCreatorTheme): string | null {
  return theme.layout.hero === "bleed" ? tokens.color.ink : null;
}

/**
 * Below layout.prose a portrait hero's photo opens the page edge to edge (its column is the screen). Where the photo
 * carries the colour along its top edge (`hero.top`, ADR 0094, the founder's choice), the browser's top area takes
 * that colour on a phone, so the photo runs on into it as on a dark page. From layout.prose the photo stands in the
 * column on the page's own ground, and so does the top. Not for the toned heroes (mono, duotone): their photo is
 * no longer the colour it was measured in.
 */
// layout.prose (640 px), where the photo stops opening the page edge to edge; below it to the hundredth of a pixel.
const PHONE = `(max-width: ${String(tokens.layout.prose - 0.02)}px)`;
const WIDER = `(min-width: ${String(tokens.layout.prose)}px)`;
export function phoneTop(profile: Pick<Page["profile"], "hero" | "avatar">, theme: ResolvedCreatorTheme): string | null {
  return theme.layout.hero === "portrait" && profile.hero?.top ? profile.hero.top : null;
}

/** The page's `theme-color`: the head's ink on Laufbahn, a portrait photo's top edge on a phone, the page's own colour else. */
export function browserThemeColor(profile: Pick<Page["profile"], "hero" | "avatar">, theme: ResolvedCreatorTheme): NonNullable<Viewport["themeColor"]> {
  const top = heroTop(profile, theme);
  if (top) return top;
  const phone = phoneTop(profile, theme);
  return phone ? [{ media: PHONE, color: phone }, { media: WIDER, color: theme.palette.bg }] : theme.palette.bg;
}

/**
 * The document's background (html and body) behind the page: what Safari 26 tints its bars from and
 * what shows in the safe areas and when the page is pulled past its top or its foot. The page's root paints its
 * own colour over it, so a phone's photo-coloured ground shows only above the page and past its ends.
 */
export function rootBackground(profile: Pick<Page["profile"], "hero" | "avatar">, theme: ResolvedCreatorTheme): string {
  const base = `html,body{background-color:${heroTop(profile, theme) ?? theme.palette.bg}}`;
  const phone = heroTop(profile, theme) ? null : phoneTop(profile, theme);
  return phone ? `${base}@media ${PHONE}{html,body{background-color:${phone}}}` : base;
}
