import type { Platform } from "@linkyo/blocks";
import { tokens } from "@linkyo/tokens";
import { Icon, PlatformIcon } from "@linkyo/ui";
import { Globe, Mail } from "lucide-react";
import type { SimpleIcon } from "simple-icons";
import {
  siApplemusic,
  siBandcamp,
  siBluesky,
  siDeezer,
  siDiscord,
  siFacebook,
  siGithub,
  siInstagram,
  siKick,
  siSoundcloud,
  siSpotify,
  siTelegram,
  siThreads,
  siTidal,
  siTiktok,
  siTwitch,
  siWhatsapp,
  siX,
  siYoutube,
  siYoutubemusic,
} from "simple-icons";

import { ANGHAMI_GLYPH, GLOBE_GLYPH, LINK_MARKS, LINKEDIN_GLYPH, LinkIconGlyph, MAIL_GLYPH, type LinkGlyphChoice } from "./link-icons";

/**
 * Platform glyphs and names, and the `sizes` hints for pictures: small and free of the page
 * renderer, so public pages (the homepage playground) can use them without loading it.
 */
const SIMPLE: Partial<Record<Platform, SimpleIcon>> = {
  youtube: siYoutube,
  youtubemusic: siYoutubemusic,
  spotify: siSpotify,
  applemusic: siApplemusic,
  soundcloud: siSoundcloud,
  deezer: siDeezer,
  tidal: siTidal,
  // Drawn for Linkyo (link-icons): Simple Icons has no Anghami mark.
  anghami: ANGHAMI_GLYPH,
  bandcamp: siBandcamp,
  tiktok: siTiktok,
  instagram: siInstagram,
  twitch: siTwitch,
  kick: siKick,
  x: siX,
  threads: siThreads,
  bluesky: siBluesky,
  discord: siDiscord,
  whatsapp: siWhatsapp,
  telegram: siTelegram,
  facebook: siFacebook,
  github: siGithub,
  linkedin: LINKEDIN_GLYPH,
  // Drawn for Linkyo, solid like the brand glyphs, so a social row never mixes filled and outline.
  email: MAIL_GLYPH,
  website: GLOBE_GLYPH,
};

const px = (n: number): string => `${n}px`;
const narrow = `(max-width: ${px(tokens.breakpoint.sm)})`;
/**
 * A share of a portfolio's canvas. Phones show it across the screen (`100vw`), on one of two columns
 * (`50vw`) or as a card of a row (`80vw`); up to the canvas width the page is the creator column,
 * where the picture takes `column` of it; from there on it takes `share` of the wide canvas (layout.work).
 */
const canvas = (share: number, phone: "100vw" | "50vw" | "80vw", column: number): string =>
  `${narrow} ${phone}, (max-width: ${px(tokens.layout.work - 1)}) ${px(Math.round(tokens.layout.creator * column))}, ${px(Math.round(tokens.layout.work * share))}`;

/**
 * `sizes` on a canvas page (ADR 0093): from layout.work the page is the wide canvas (layout.work wide),
 * and each picture takes its share of it; below, the phone's value, so narrower screens pick the same file.
 */
const work = tokens.layout.work;
const gap = (key: "2" | "3" | "6") => tokens.spacing[key];
const atWork = (width: number, phone: string): string => `(min-width: ${px(work)}) ${px(Math.round(width))}, ${phone}`;
/** `count` of the canvas's twelve columns (gap 6 between them). */
const columns = (count: number): number => ((work - 11 * gap("6")) / 12) * count + (count - 1) * gap("6");
/** One of `count` in a row across the canvas, `between` apart. */
const share = (count: number, between: "2" | "3" | "6"): number => (work - (count - 1) * gap(between)) / count;

/** `sizes` hints for next/image, derived from layout tokens (no raw lengths in components). */
export const mediaSizes = {
  avatar: px(tokens.size.avatar2xl),
  cover: px(tokens.spacing["32"]),
  thumb: px(tokens.spacing["20"]),
  column: `${narrow} 100vw, ${px(tokens.layout.creator)}`,
  half: `${narrow} 50vw, ${px(Math.round(tokens.layout.creator / 2))}`,
  third: `${narrow} 33vw, ${px(Math.round(tokens.layout.creator / 3))}`,
  // One rule for rows on phones (ADR 0094, audit item 12): a short is two fifths of the row, a gallery's picture four
  // fifths (three fifths of the column from @prose), so the next card always shows.
  short: `${narrow} 40vw, ${px(Math.round((tokens.layout.creator * 2) / 5))}`,
  gallery: `${narrow} 80vw, ${px(Math.round((tokens.layout.creator * 3) / 5))}`,
  wide: `${narrow} 100vw, ${px(tokens.layout.content)}`,
  // The blurred glow behind the column (ADR 0094, audit item 31): blur-ambient leaves no detail, so the smallest
  // picture does; it asked for one as wide as the screen (3840 px, about 150 KB, to draw a haze).
  ambient: px(tokens.spacing["24"]),
  // Portfolios: a picture across the canvas, on two thirds of it, on a half and on a third; the
  // hero plate beside the name (seven of twelve columns) and a card of a row to swipe.
  work: canvas(1, "100vw", 1),
  workTwoThirds: canvas(2 / 3, "100vw", 1),
  workHalf: canvas(1 / 2, "50vw", 1 / 2),
  workThird: canvas(1 / 3, "50vw", 1 / 2),
  workPlate: canvas(7 / 12, "100vw", 1),
  workRail: canvas(1 / 3, "80vw", 2 / 5),
  // A tile of a half or a third that stands alone on phones and in the creator column, where it
  // spans both columns of the grid.
  workHalfAlone: canvas(1 / 2, "100vw", 1),
  workThirdAlone: canvas(1 / 3, "100vw", 1),
  // The gallery grid: two columns up to the canvas, four on it.
  workQuarter: canvas(1 / 4, "50vw", 1 / 2),
  // The end box of a list row: the 80 px thumbnail, and on the canvas two of twelve columns
  // (with the row's gap of spacing 6 between them).
  workRowEnd: `(max-width: ${px(tokens.layout.work - 1)}) ${px(tokens.spacing["20"])}, ${px(
    Math.round(((tokens.layout.work - 11 * tokens.spacing["6"]) / 12) * 2 + tokens.spacing["6"]),
  )}`,
  // The same row inside the creator column (templates without the wide canvas).
  rail: `${narrow} 80vw, ${px(Math.round((tokens.layout.creator * 2) / 5))}`,
} as const;

export const platformName = (platform: Platform): string => SIMPLE[platform]?.title ?? "Website";

export function PlatformGlyph({
  platform,
  size = "md",
  className,
  outlineWeb = false,
}: {
  platform: Platform;
  size?: "sm" | "md" | "lg";
  className?: string | undefined;
  /**
   * The outline globe and envelope of before C-07 for a website and an e-mail address. Only Laufbahn's
   * social row asks for it: its rendering must not change (Stage 2 rule 6). Brands stay solid.
   */
  outlineWeb?: boolean;
}) {
  if (outlineWeb && (platform === "email" || platform === "website" || !(platform in SIMPLE))) {
    return <Icon icon={platform === "email" ? Mail : Globe} size={size} className={className} />;
  }
  // Anything unknown (older stored data) is a website: the solid globe, never an outline icon.
  return <PlatformIcon icon={SIMPLE[platform] ?? GLOBE_GLYPH} size={size} className={className} />;
}

/** The icon in front of a link (`linkGlyph`): a platform's glyph, a marketplace's mark, or a semantic icon. */
export function LinkGlyph({ glyph, size = "md", className }: { glyph: LinkGlyphChoice; size?: "sm" | "md" | "lg"; className?: string | undefined }) {
  if (glyph.kind === "platform") return <PlatformGlyph platform={glyph.platform} size={size} className={className} />;
  if (glyph.kind === "mark") return <PlatformIcon icon={LINK_MARKS[glyph.mark]} size={size} className={className} />;
  return <LinkIconGlyph icon={glyph.icon} size={size} className={className} />;
}

export const deskSizes = {
  /** The hero's photo: six of the twelve columns, beside the words. */
  heroPhoto: atWork(columns(6), mediaSizes.column),
  /** The highlighted card's picture: seven columns, its words beside it. */
  card: atWork(columns(7), mediaSizes.column),
  /** A highlighted card that sells a product (ADR 0094): six columns, square, its words beside it. */
  productCard: atWork(columns(6), mediaSizes.column),
  /** A highlighted first video: eight columns, its title beside it. */
  leadVideo: atWork(columns(8), mediaSizes.column),
  /** The lookbook's bento: the lead (two of four, and the gap between) and a tile. */
  bentoLead: atWork(2 * share(4, "2") + gap("2"), mediaSizes.gallery),
  bentoTile: atWork(share(4, "2"), mediaSizes.gallery),
  /** The media kit's cover portrait (ADR 0095): four of the twelve columns, beside the words; not drawn below layout.work. */
  kitPortrait: atWork(columns(4), mediaSizes.column),
} as const;

/** One of `count` in a row across the canvas of a canvas page, `between` apart (gap 6 for cards, 3 for a row's, 2 for pictures). */
export const deskRow = (count: number, between: "2" | "3" | "6", phone: string): string => atWork(share(count, between), phone);
