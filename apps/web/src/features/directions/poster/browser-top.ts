import type { Page } from "@linkyo/blocks";
import { tokens } from "@linkyo/tokens";
import type { ResolvedCreatorTheme } from "@linkyo/tokens/creator";
import type { Viewport } from "next";

/**
 * The browser's own top area (the status bar, Safari's and Chrome's bars) over a creator page.
 *
 * Browsers tint it from the page. Chrome and older Safari read `theme-color` (and the document's background, html and
 * body). Safari 26 ignores `theme-color` and samples what is painted at the page's top edge: the topmost box there
 * with a background of its own. On a creator page that is not the body: the page's root (`.poster-scope`,
 * `bg-creator-bg`) covers it, so Safari takes the root's colour unless an element at the top edge paints its own.
 * Most heroes open on the page's own ground, so the page colour is right. Laufbahn (the bleed hero, ADR 0069
 * round 6) opens with its head on ink at every width, with or without a picture, and closes with its Kontakt band on
 * ink: the head paints ink itself, so the top is ink at every width, in every browser. The page between keeps its own
 * ground.
 */

/** The colour at the top of the page when it is not the page's own, else null. */
export function heroTop(_profile: Pick<Page["profile"], "hero" | "avatar">, theme: ResolvedCreatorTheme): string | null {
  return theme.layout.hero === "bleed" ? tokens.color.ink : null;
}

/**
 * Below layout.prose a portrait hero's photo opens the page edge to edge (its column is the screen). Where the photo
 * carries the colour along its top edge (`hero.top`, ADR 0094, the founder's choice), the browser's top area takes
 * that colour on a phone, so the photo runs on into it as on a dark page. `theme-color` and the document's background
 * say so for Chrome and older Safari; for Safari 26 the photo's frame, the box at the page's top edge, paints the
 * colour itself (`max-sm:bg-(--hero-top)` in `PosterHero`, the same query as `PHONE`). The frame is masked into the
 * page with the photo and the opaque photo covers it, so nobody sees it: only the browser's sampling does (the
 * Chili Massage and Elijah Buchan previews had a cream and a near-white strip over their photos on an iPhone).
 * From layout.prose the photo stands in the column on the page's own ground, and so does the top. Not for the toned
 * heroes (mono, duotone): their photo is no longer the colour it was measured in.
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
 * The document's background (html and body) behind the page: what Chrome and older Safari tint their bars from and
 * what shows in the safe areas and when the page is pulled past its top or its foot. The page's root paints its
 * own colour over it, so a phone's photo-coloured ground shows only above the page and past its ends; Safari 26 samples
 * the root (or the box at the top edge that paints its own colour, as the portrait photo's frame does), not this.
 */
export function rootBackground(profile: Pick<Page["profile"], "hero" | "avatar">, theme: ResolvedCreatorTheme): string {
  const base = `html,body{background-color:${heroTop(profile, theme) ?? theme.palette.bg}}`;
  const phone = heroTop(profile, theme) ? null : phoneTop(profile, theme);
  return phone ? `${base}@media ${PHONE}{html,body{background-color:${phone}}}` : base;
}
