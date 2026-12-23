import type { Page } from "@linkyo/blocks";
import { tokens } from "@linkyo/tokens";
import type { ResolvedCreatorTheme } from "@linkyo/tokens/creator";
import type { Viewport } from "next";

import { schemeColor, schemeStyle } from "@/features/creator/auto-mode";

/**
 * The browser's own top area (the status bar, Safari's and Chrome's bars) over a creator page.
 *
 * Browsers tint it from the page. Chrome and older Safari read `theme-color` (and the document's background, html and
 * body). Safari 26 ignores `theme-color`; what it takes instead is not documented and has not been checked on a device
 * here. What is known: on an iPhone it showed the page's cream over Chili Massage's photo although html and body were
 * the photo's colour, so it does not take the document's background alone. Two readings fit that, and the page answers
 * both: (1) it takes the box painted at the page's top edge, the topmost one with a background of its own (without one,
 * the page's root, `.poster-scope`, `bg-creator-bg`, which covers the body); (2) it takes a fixed or sticky box at the
 * top edge, even one that is away: the compact bar (`PosterBar`, sticky at the top, hidden until the hero has gone by)
 * painted the page's cream there. Most heroes open on the page's own ground, so the page colour is right either way.
 * Laufbahn (the bleed hero, ADR 0069 round 6) opens with its head on ink at every width and its own bar is ink as well,
 * so both readings give ink there; it cannot tell them apart. The page between keeps its own ground.
 */

/** The colour at the top of the page when it is not the page's own, else null. */
export function heroTop(_profile: Pick<Page["profile"], "hero" | "avatar">, theme: ResolvedCreatorTheme): string | null {
  return theme.layout.hero === "bleed" ? tokens.color.ink : null;
}

/**
 * Below layout.prose a portrait hero's photo opens the page edge to edge (its column is the screen). Where the photo
 * carries the colour along its top edge (`hero.top`, ADR 0094, the founder's choice), the browser's top area takes
 * that colour on a phone, so the photo runs on into it as on a dark page. `theme-color` and the document's background
 * say so for Chrome and older Safari. For Safari 26 both boxes it may read at the top edge paint the colour below
 * layout.prose (`max-sm`, the same query as `PHONE`): the photo's frame (`max-sm:bg-(color:--hero-top)` in
 * `PosterHero`), behind the opaque photo and masked into the page with it, and the compact bar while it is away
 * (`PosterBar`; shown, it is the page's colour again, which is then what is under it). Nobody sees either once the
 * photo is there: only the browser's sampling may. Before it is there (a remote picture has no blurred placeholder; a
 * sample picture's covers the frame), or if it cannot load, the frame's colour shows only as a short fade at its top
 * edge: the page's own colour lies over it from a tenth of the way down (ADR 0094). From layout.prose the photo stands in the column on the
 * page's own ground, and so does the top. Not for the toned heroes (mono, duotone): their photo is no longer the
 * colour it was measured in.
 */
// layout.prose (640 px), where the photo stops opening the page edge to edge; below it to the hundredth of a pixel.
const PHONE = `(max-width: ${String(tokens.layout.prose - 0.02)}px)`;
const WIDER = `(min-width: ${String(tokens.layout.prose)}px)`;
export function phoneTop(profile: Pick<Page["profile"], "hero" | "avatar">, theme: ResolvedCreatorTheme): string | null {
  return theme.layout.hero === "portrait" && profile.hero?.top ? profile.hero.top : null;
}

/**
 * The page's `theme-color`: the head's ink on Laufbahn, a portrait photo's top edge on a phone, the page's own colour else.
 * With a dark twin (`dark`, a page that is dark in dark mode; features/creator/auto-mode.ts) the page's own colour is one
 * for each scheme; a photo keeps its colour in both.
 */
export function browserThemeColor(profile: Pick<Page["profile"], "hero" | "avatar">, theme: ResolvedCreatorTheme, dark: ResolvedCreatorTheme | null = null): NonNullable<Viewport["themeColor"]> {
  const top = heroTop(profile, theme);
  if (top) return top;
  const phone = phoneTop(profile, theme);
  if (!phone) return schemeColor(theme, dark);
  if (!dark) return [{ media: PHONE, color: phone }, { media: WIDER, color: theme.palette.bg }];
  return [
    { media: PHONE, color: phone },
    { media: `${WIDER} and (prefers-color-scheme: light)`, color: theme.palette.bg },
    { media: `${WIDER} and (prefers-color-scheme: dark)`, color: dark.palette.bg },
  ];
}

/**
 * The document's background (html and body) behind the page: what Chrome and older Safari tint their bars from and
 * what shows in the safe areas and when the page is pulled past its top or its foot. The page's root paints its
 * own colour over it, so a phone's photo-coloured ground shows only above the page and past its ends. Safari 26 did not
 * take it alone on an iPhone (above).
 *
 * With a dark twin the rule that puts the dark palette on the page stands here too, before the phone's photo colour, which
 * stays the last word on a phone.
 */
export function rootBackground(profile: Pick<Page["profile"], "hero" | "avatar">, theme: ResolvedCreatorTheme, dark: ResolvedCreatorTheme | null = null): string {
  const base = `html,body{background-color:${heroTop(profile, theme) ?? theme.palette.bg}}${schemeStyle(theme, dark)}`;
  const phone = heroTop(profile, theme) ? null : phoneTop(profile, theme);
  return phone ? `${base}@media ${PHONE}{html,body{background-color:${phone}}}` : base;
}
