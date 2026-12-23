import { hasImage, type AiProfileField, type BlockOf, type Page } from "@linkyo/blocks";
import { contactStatus } from "@linkyo/blocks/project";
import { creatorTokens, tokens } from "@linkyo/tokens";
import { PAIRING_IDS, type ResolvedCreatorTheme } from "@linkyo/tokens/creator";
import { cn, Icon, icons } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import type { CSSProperties, ReactNode } from "react";

import { initials, MediaImage, mediaSizes, Monogram, PlatformGlyph, platformName } from "../shared/creator-kit";
import { LinkIconGlyph } from "../shared/link-icons";
import { deskSizes } from "../shared/platforms";
import { HeroMotion } from "../shared/motion";
import { ltrIslands } from "../shared/ltr-islands";
import { BarActionGlyph } from "./bar-action-glyph";
import { BarRevealIsland, BarTopIsland } from "./bar-island";
import { phoneTop } from "./browser-top";
import { HeroLive } from "./live";
import { plateFrame, plateRatio } from "./projects";
import { ShareButton } from "./share";
import { displayStyle, pageSide, pressable } from "./styles";

type Profile = Page["profile"];
type Contact = BlockOf<"contact">;
/** The page's one primary action (`primaryAction`). */
type Primary = Contact["primary"];

/** `data-ai-generated` on a profile text an AI draft wrote (AI Act Art. 50(2)); nothing otherwise. */
export const aiText = (profile: Profile, field: AiProfileField) => (profile.aiFields?.includes(field) ? { "data-ai-generated": "true" } : {});

/**
 * Average advance per character of each display face, measured on real names (em per character).
 * Used to size the name so that it stays on one line whenever that still reads large.
 */
export const GLYPH_WIDTH: Record<string, number> = { classic: 0.53, stage: 0.47, editorial: 0.46, modern: 0.49, bold: 0.48, elegant: 0.5, tech: 0.52, grotesk: 0.52, arabic: 0.47 };

/**
 * Latin letters on an Arabic page (audit C-04). The Arabic face has no Latin letters, so a Latin name
 * there is set, bold, in whatever sans face the device falls back to, and those are much wider than
 * the Arabic average: "Ardmwtzzmol" ran past the column. Advance per letter class in em, measured on
 * bold system sans faces (Inter, Roboto, Helvetica-like) and rounded up, so the estimate errs on the
 * small side. Every other character (Arabic letters, spaces, marks) keeps the Arabic average.
 */
const LATIN_ON_ARABIC: readonly (readonly [RegExp, number])[] = [
  [/[ijlI.,'’:;!|]/, 0.3],
  [/[frt]/, 0.42],
  [/[mw]/, 0.92],
  [/[MW]/, 1.04],
  [/[A-Z]/, 0.74],
  [/[a-z0-9]/, 0.62],
  // Latin letters with accents (é, ł, ß …): as wide as a capital, to stay on the safe side.
  [/[\u00C0-\u024F]/, 0.74],
  [/[-_&+/]/, 0.42],
];

/** The name's estimated width in em: per character on Arabic pages, the face's average elsewhere. */
export function nameEms(name: string, pairing: string, rtlScript: boolean): number {
  const average = GLYPH_WIDTH[pairing] ?? GLYPH_WIDTH.classic ?? 0.53;
  const characters = Array.from(name);
  if (!rtlScript) return characters.length * average;
  const arabic = GLYPH_WIDTH.arabic ?? average;
  return characters.reduce((sum, character) => sum + (LATIN_ON_ARABIC.find(([pattern]) => pattern.test(character))?.[1] ?? arabic), 0);
}

/**
 * The name's sizes in the two portfolio heroes, fitted like every name. The plate keeps it quiet on
 * phones (the work is the loudest thing) and lets it grow beside the plate; the statement sets it as
 * large as the screen allows. Arabic: the plate's light weight reads one step larger on phones, and
 * no Arabic name takes the largest step.
 */
const NAME_SCALE = {
  plate: {
    ltr: "text-[length:clamp(var(--text-h1),var(--name-fit),var(--text-display-sm))] @work:text-[length:clamp(var(--text-h1),var(--name-fit-work),var(--text-display-xl))] leading-none",
    rtl: "text-[length:clamp(var(--text-h1),var(--name-fit),var(--text-display))] @work:text-[length:clamp(var(--text-h1),var(--name-fit-work),var(--text-display-xl))] leading-snug",
  },
  statement: {
    ltr: "text-[length:clamp(var(--text-h1),var(--name-fit),var(--text-display-xl))] @work:text-[length:clamp(var(--text-h1),var(--name-fit-work),var(--text-display-2xl))] leading-none",
    rtl: "text-[length:clamp(var(--text-h1),var(--name-fit),var(--text-display))] @work:text-[length:clamp(var(--text-h1),var(--name-fit-work),var(--text-display-xl))] leading-tight",
  },
  // Grundriss's title block and Logbuch's README: the plate's sizes, on less room (a box's padding, a
  // heading mark), so a long name may take one step less (h2) before it would break.
  block: {
    ltr: "text-[length:clamp(var(--text-h2),var(--name-fit),var(--text-display-sm))] @work:text-[length:clamp(var(--text-h2),var(--name-fit-work),var(--text-display-xl))] leading-none",
    rtl: "text-[length:clamp(var(--text-h2),var(--name-fit),var(--text-display))] @work:text-[length:clamp(var(--text-h2),var(--name-fit-work),var(--text-display-xl))] leading-snug",
  },
} as const;

export function Name({
  profile,
  isRtl,
  theme,
  compact = false,
  scale,
  inset,
  desk = false,
  example = false,
}: {
  profile: Profile;
  isRtl: boolean;
  theme: ResolvedCreatorTheme;
  compact?: boolean;
  scale?: keyof typeof NAME_SCALE;
  /** What else shares the name's line or box (a title block's padding, a heading mark and an avatar), as a sum of tokens. */
  inset?: string | undefined;
  /**
   * A canvas page (ADR 0093): from layout.work the name stands in five of the canvas's twelve columns,
   * beside the photo, and is fitted to them (as the plate's name is), not to the screen.
   */
  desk?: boolean | undefined;
  /** The verified mark is an example (a prepared preview, ADR 0094): named so. */
  example?: boolean | undefined;
}) {
  const t = useTranslations("creator");
  const pairing = PAIRING_IDS.find((id) => creatorTokens.pairings[id] === theme.pairing) ?? "classic";
  const ems = nameEms(profile.displayName, pairing, isRtl);
  const less = inset ? ` - (${inset})` : "";
  // Room for the name: the column minus the gutters (and the verified badge), shared by its characters.
  const room = profile.verified
    ? `min(100cqi, var(--container-creator)) - 2 * var(--spacing-creator-gutter) - var(--spacing-icon-lg) - var(--spacing-2)${less}`
    : `min(100cqi, var(--container-creator)) - 2 * var(--spacing-creator-gutter)${less}`;
  // On the wide canvas: five of its twelve columns beside the plate, or the whole canvas.
  const canvas = "min(100cqi - 2 * var(--spacing-creator-gutter), var(--container-work))";
  const badge = profile.verified ? " - var(--spacing-icon-lg) - var(--spacing-2)" : "";
  const workRoom = scale === "plate" || scale === "block" ? `(${canvas} - 11 * var(--spacing-6)) * 5 / 12 + 4 * var(--spacing-6)${badge}${less}` : `${canvas}${badge}${less}`;
  const fit = scale ? { "--name-fit": `calc((${room}) / ${ems.toFixed(2)})`, "--name-fit-work": `calc((${workRoom}) / ${ems.toFixed(2)})` } : { "--name-fit": `calc((${room}) / ${ems.toFixed(2)})` };
  const deskRoom = `(${canvas} - 11 * var(--spacing-6)) * 5 / 12 + 4 * var(--spacing-6)${badge}`;
  const deskFit = desk ? { "--name-fit-desk": `calc((${deskRoom}) / ${ems.toFixed(2)})` } : {};
  return (
    <h1
      className={cn(
        // A word longer than the line at the smallest size breaks rather than running past the column
        // (`anywhere`, unlike `break-word`, also lets the heading's box shrink to the column).
        "font-creator-display text-balance wrap-anywhere",
        // Never larger than the display size, never smaller than a headline; long names still wrap.
        // Compact (portfolios): a headline, so the work stays the loudest thing.
        scale
          ? NAME_SCALE[scale][isRtl ? "rtl" : "ltr"]
          : compact
            ? "text-[length:clamp(var(--text-h2),var(--name-fit),var(--text-h1))] @prose:text-[length:clamp(var(--text-h2),var(--name-fit),var(--text-display-sm))]"
            : "text-[length:clamp(var(--text-h1),var(--name-fit),var(--text-display))] @prose:text-[length:clamp(var(--text-h1),var(--name-fit),var(--text-display-xl))]",
        !scale && (isRtl ? "leading-tight" : "leading-none"),
        desk && "@work:text-[length:clamp(var(--text-h1),var(--name-fit-desk),var(--text-display-xl))]",
      )}
      style={{ ...displayStyle, ...fit, ...deskFit }}
      {...aiText(profile, "displayName")}
    >
      {/* The name runs in its own direction (a Latin name on an Arabic page, and the reverse), so its
          punctuation stays in place; the heading itself keeps the hero's alignment. */}
      <bdi dir="auto">{profile.displayName}</bdi>
      {profile.verified ? (
        <span className="ms-2 inline-block align-middle text-creator-accent-text">
          <Icon icon={icons.verified} size="lg" label={t(example ? "verifiedExample" : "verified")} />
        </span>
      ) : null}
    </h1>
  );
}

/** How many social icons one row holds on a phone `width` wide (its column less the gutters). */
export function socialsPerRow(width: number, plain: boolean, start: boolean): number {
  const item = plain ? tokens.size.touchTarget : tokens.size.controlXl;
  const gap = plain ? tokens.spacing["2"] : tokens.spacing["3"];
  // A row at the reading start reaches one gap further (it is pulled out by -ms-3, so glyphs line up).
  const room = width - 2 * tokens.spacing.creatorGutter + (start ? tokens.spacing["3"] : 0);
  return Math.max(1, Math.floor((room + gap) / (item + gap)));
}

/** Whether `count` icons in rows of `perRow` leave the last one alone on its row. */
const orphans = (count: number, perRow: number) => count > perRow && count % perRow === 1;

/**
 * Icons per row for every phone from `from` up to (not including) `to` px wide, so that at no width in
 * that range a row ends with a single icon: null when no width there leaves one alone (the icons wrap
 * as they fit), else one count that the narrowest phone holds and that leaves no icon alone, used at
 * every width of the range (6 tiles from 320 to 639: 3 + 3, where 375 would give 5 + 1; 9 tiles from
 * 390: 5 + 4, where 600 would give 8 + 1). The rows are as even as the narrowest phone allows: 11
 * icons where a row holds 5 are 4 + 4 + 3.
 */
export function balancedRow(count: number, from: number, to: number, plain: boolean, start: boolean): number | null {
  const narrowest = socialsPerRow(from, plain, start);
  const widest = socialsPerRow(to - 1, plain, start);
  // Between the narrowest and the widest phone a row holds every count in between (one more per step).
  let alone = false;
  for (let perRow = narrowest; perRow <= widest; perRow++) alone ||= orphans(count, perRow);
  if (!alone) return null;
  for (let rows = Math.ceil(count / narrowest); rows <= count; rows++) {
    const perRow = Math.ceil(count / rows);
    if (!orphans(count, perRow)) return perRow;
  }
  return null;
}

/** The width of `count` icons in a row, in tokens. */
const rowWidth = (count: number, plain: boolean): string =>
  `calc(${String(count)} * var(${plain ? "--spacing-touch-target" : "--spacing-control-xl"}) + ${String(count - 1)} * var(${plain ? "--spacing-2" : "--spacing-3"}))`;

/**
 * Social profiles under the name: round tiles, or (plain) bare glyphs at a larger size for quiet looks.
 * `solid` draws a website and an e-mail address with the solid globe and envelope like the brands
 * (C-07); every hero here passes it. Laufbahn's hero calls this without it and keeps its outline pair.
 *
 * `balance` (every hero but Laufbahn's): on phones no row ends with one icon alone. Where the icons
 * would leave one on a row of its own at any phone width, the list is narrowed to a balanced count
 * (`balancedRow`) for the whole of that width range: from layout.preview-compact (320) to
 * layout.preview (390), and from there to layout.prose (640), where the page becomes the column. The
 * column and wider screens are unchanged.
 */
export function Socials({
  block,
  plain,
  start = false,
  solid = false,
  balance = false,
  inverse = false,
  desk = false,
}: {
  block: BlockOf<"socials">;
  plain: boolean;
  start?: boolean;
  /** A canvas page (ADR 0093): from layout.work the row starts at the reading edge, beside the photo. */
  desk?: boolean | undefined;
  solid?: boolean;
  balance?: boolean;
  /** On ink (Laufbahn's head): white glyphs and the white focus ring. */
  inverse?: boolean;
}) {
  const { preview, previewCompact, prose } = tokens.layout;
  const phone = balance ? balancedRow(block.items.length, preview, prose, plain, start) : null;
  const narrow = balance ? balancedRow(block.items.length, previewCompact, preview, plain, start) : null;
  const style = {
    ...(phone ? { "--socials-row": rowWidth(phone, plain) } : {}),
    ...(narrow ? { "--socials-row-narrow": rowWidth(narrow, plain) } : {}),
  } as CSSProperties;
  return (
    <ul
      data-block={block.id}
      style={phone || narrow ? style : undefined}
      className={cn(
        "flex flex-wrap",
        start ? "-ms-3 justify-start" : "justify-center",
        desk && !start && (plain ? "@work:-ms-3 @work:justify-start" : "@work:justify-start"),
        plain ? "gap-2" : "gap-3",
        phone && "@preview:@max-prose:max-w-(--socials-row)",
        narrow && "@max-preview:max-w-(--socials-row-narrow)",
      )}
    >
      {block.items.map((item) => (
        <li key={item.url}>
          <a
            href={item.url}
            aria-label={platformName(item.platform)}
            className={cn(
              inverse
                ? "grid place-items-center rounded-full text-white duration-micro focus-visible:focus-ring-inverse active:scale-pressed"
                : "grid place-items-center rounded-full text-creator-fg duration-micro focus-visible:focus-ring active:scale-pressed",
              plain
                ? "size-touch-target transition-[opacity,scale] hover:opacity-secondary"
                : "size-control-xl bg-creator-surface-2 transition-[background-color,scale] hover:bg-creator-line-strong",
            )}
          >
            <PlatformGlyph platform={item.platform} size={plain ? "lg" : "md"} outlineWeb={!solid} />
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Headline numbers: social proof right under the name, read as "value · label". */
export function Stats({
  stats,
  start = false,
  desk = false,
}: {
  stats: NonNullable<Profile["stats"]>;
  start?: boolean;
  /** A canvas page (ADR 0093): from layout.work the numbers start at the reading edge, as `start` does from the column on. */
  desk?: boolean | undefined;
}) {
  return (
    <dl className={cn("mt-1 grid w-full max-w-prose auto-cols-fr grid-flow-col divide-x divide-creator-line", start && "@prose:w-auto @prose:auto-cols-max", desk && "@work:w-auto @work:auto-cols-max")}>
      {stats.map((stat) => (
        // In a hero that starts at the reading edge the first number stands on that edge too. Each column packs from its
        // top (column-reverse: the end is the top), so a label on two lines never lifts its value above the others.
        <div key={stat.label} className={cn("flex min-w-0 flex-col-reverse justify-end gap-1", start ? "items-start px-4 first:ps-0 @prose:px-6" : "items-center px-2", desk && !start && "@work:items-start @work:px-6 @work:first:ps-0")}>
          <dt className="text-caption text-balance text-creator-fg-muted">{ltrIslands(stat.label)}</dt>
          <dd className="text-h3 leading-none font-bold whitespace-nowrap">{stat.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The owner's availability in their own words: a still dot in the accent and the text, which carries the meaning. */
export function StatusLine({ text }: { text: string }) {
  return (
    <p className="inline-flex min-w-0 items-center gap-2 text-small font-medium">
      <span aria-hidden className="size-dot shrink-0 rounded-full bg-creator-accent" />
      <span dir="auto" className={cn(pageSide, "min-w-0 break-words")}>
        {text}
      </span>
    </p>
  );
}

/** A CV is called a PDF only when its address says so. */
export function isPdf(url: string): boolean {
  try {
    return new URL(url).pathname.toLowerCase().endsWith(".pdf");
  } catch {
    return false;
  }
}

/**
 * The hero's row of a page with a contact block, in every template: the availability line, the
 * page's one primary action as a filled button (full width on phones) and the CV as a text link.
 * A page without a contact block has no such row: nothing is promoted in its place. Without its button (`button`
 * off: an opening link above already leads where it leads) the row keeps the availability line and the CV, and is not
 * drawn when it has neither.
 */
export function HeroActions({
  contact,
  primary,
  now,
  align,
  button = true,
  status = true,
  className,
  style,
  extra,
  desk = false,
}: {
  contact: Contact;
  /** `primaryAction()` of the page: the same action the bar and the closing band show. */
  primary: Primary;
  now: Date;
  align: "start" | "center";
  /** Off when one of the hero's opening links already leads to the primary action: shown once. */
  button?: boolean;
  /** Off when the hero prints the availability line elsewhere (the statement hero, beside the avatar). */
  status?: boolean;
  className?: string | undefined;
  style?: CSSProperties | undefined;
  /** A quiet action after the CV link, in the same row (Laufbahn's "read on"). */
  extra?: ReactNode;
  /** A canvas page (ADR 0093): centred on phones, at the reading edge from layout.work, beside the photo. */
  desk?: boolean | undefined;
}) {
  const t = useTranslations("creator");
  const line = status ? contactStatus(contact, now) : null;
  const cv = contact.links?.find((link) => link.kind === "cv");
  if (!button && !line && !cv && !extra) return null;
  return (
    <div
      data-hero-actions
      data-block={contact.id}
      className={cn("grid w-full grid-cols-1 gap-3", align === "start" ? "justify-items-start" : "justify-items-center", desk && "@work:justify-items-start", className)}
      style={style}
    >
      {line ? <StatusLine text={line} /> : null}
      {button || cv || extra ? (
      <div className={cn("flex w-full flex-wrap items-center gap-x-5 gap-y-1", align === "start" ? "justify-start" : "justify-center", desk && "@work:justify-start")}>
        {button ? (
          <a
            href={primary.url}
            className={cn(
              "inline-flex min-h-control-xl w-full items-center justify-center gap-2 rounded-creator-button bg-creator-accent px-6 py-2 text-center text-body leading-snug font-semibold text-creator-accent-fg @prose:w-auto",
              pressable,
            )}
          >
            {primary.icon ? <LinkIconGlyph icon={primary.icon} size="md" className="shrink-0" /> : null}
            <span dir="auto" className="min-w-0 break-words">
              {primary.label}
            </span>
          </a>
        ) : null}
        {cv ? (
          <a
            href={cv.url}
            className="inline-flex min-h-touch-target items-center gap-2 rounded-xs text-small font-semibold text-creator-accent-text transition-colors duration-micro hover:text-creator-fg focus-visible:focus-ring"
          >
            <Icon icon={icons.document} size="sm" className="shrink-0" />
            <span dir="auto">{cv.label?.trim() ? cv.label : t(isPdf(cv.url) ? "portfolio.cvPdf" : "portfolio.cv")}</span>
          </a>
        ) : null}
        {extra}
      </div>
      ) : null}
    </div>
  );
}

/** The creator's photo (or moving picture) filling its frame. */
function Photo({ profile, preview, className, imageClass }: { profile: Profile; preview: boolean; className?: string; imageClass?: string }) {
  const photo = profile.hero ?? profile.avatar;
  return (
    <div className={cn("relative overflow-hidden bg-creator-surface-2", className)}>
      <MediaImage src={photo.src} focal={photo.focal} alt={photo.alt} sizes={mediaSizes.column} priority={!preview} className={imageClass} />
      {profile.motion ? <HeroMotion src={profile.motion.src} /> : null}
    </div>
  );
}

/**
 * The hero. Nine treatments chosen by the template:
 * - portrait: the photo fades into the page, the name overlaps the fade;
 * - mono: the same in black and white (photo and moving picture), for editorial looks;
 * - duotone: the photo is toned into the page color (screen for dark photos, multiply for light);
 * - logo: the creator's logo over a softly blurred photo (falls back to portrait without a logo);
 * - cinema (Studio): a full-height still that settles like a slow camera move, the name set low and
 *   large at the reading start, over the photo;
 * - halo (Aura): a round portrait inside a slowly turning ring of the page's colors;
 * - inset (Folio): a framed picture that uncovers itself, the name smaller, at the reading start;
 * - frame (Signal): a square picture whose corner marks lock on as the page opens, a blinking cursor;
 * - arch (Bloom): the portrait in an arch that rises in, an outline arch offset behind it;
 * - plate (Werkbogen): the work opens the page. A quiet role line with a small portrait, the name,
 *   then the first project's cover as a large plate that leads to that project (`plate`); the
 *   sentence and the actions follow. On the wide canvas the words stand beside the plate;
 * - statement (Tiefdruck): no large picture. A small portrait with the availability line, then the
 *   name as large as the screen allows, the role line, the sentence, the numbers and the actions.
 * On scroll the hero softens and fades away (CSS scroll-driven animation, no JavaScript). A moving
 * picture (profile.motion) loops silently over the photo, always in its own colors (portrait). The
 * newer templates (motion "reveal") bring their lines in one after the other; never with reduced motion.
 *
 * A page with a contact block shows `HeroActions` in every hero; a page without one shows nothing
 * in its place. The portrait, mono and duotone heroes open with the page's actions (`opening`, ADR 0094):
 * the photo capped by the screen's height, then the name, the role, the sentence, the contact action and
 * the opening links, then the profiles and the numbers. Every other hero carries Share (ADR 0094): in the
 * photo's top end corner, or after the action behind a hairline (`HeroShare`) where words open the page. A hero
 * that opens with actions carries none (the founder's choice): its page offers Share in the compact bar.
 */
export function PosterHero({
  profile,
  socials,
  live,
  theme,
  preview,
  contact,
  primary,
  echoed = false,
  now,
  plate,
  desk = false,
  verifiedExample = false,
  opening = false,
  afterTagline,
  links,
  banner = false,
}: {
  profile: Profile;
  socials: BlockOf<"socials"> | undefined;
  live?: BlockOf<"live"> | undefined;
  theme: ResolvedCreatorTheme;
  preview: boolean;
  /** The page's contact block, and its primary action (`primaryAction`): both or neither. */
  contact?: Contact | undefined;
  primary?: Primary | null | undefined;
  /**
   * One of the opening links (`links`) already leads to the primary action: the hero's actions keep the availability
   * line and the CV but not the button, so the page offers it once (the closing band and the compact bar still do).
   */
  echoed?: boolean | undefined;
  now?: Date | undefined;
  /** Plate hero: the first project as the plate (`ProjectPlate`), when it has a picture. */
  plate?: ReactNode;
  /**
   * A canvas page (ADR 0093, portrait, mono and duotone heroes): from layout.work the header is a
   * subgrid of the hero's twelve columns, its words in the first five beside the photo in the last six
   * (4:5, never taller than the screen allows). The page puts its opening links under the words.
   */
  desk?: boolean | undefined;
  /** The verified mark is an example (a prepared preview, ADR 0094). */
  verifiedExample?: boolean | undefined;
  /**
   * The hero opens with the page's actions (ADR 0094, audit item 1; the renderer decides, `opensWithActions`): the
   * photo is never taller than the screen less 2 × spacing-32, and under the name come the role, the line about the
   * work, the contact action and the opening links (`links`), then the profiles and the numbers.
   */
  opening?: boolean | undefined;
  afterTagline?: ReactNode;
  /** The page's opening links, drawn under the words of a hero that opens with actions. */
  links?: ReactNode;
  /** A label lies over the top of the hero (a preview's or an example's): the Share button stands below it. */
  banner?: boolean | undefined;
}) {
  const isRtl = profile.locale === "ar";
  const photo = profile.hero ?? profile.avatar;
  const layout = theme.layout.hero;
  const plain = theme.layout.socials === "plain";
  const enter = theme.layout.motion === "reveal";
  // Each line of the hero's words rises in after the one before (newer templates only), all of it within 400 ms. What
  // can be tapped (the actions, the opening links, Share, the profiles) never rises: it is there from the first paint
  // (programme D1.5).
  const rise = (index: number) => (enter ? { className: "poster-rise", style: { "--poster-i": index } as CSSProperties } : { className: undefined, style: undefined });
  const actions = (align: "start" | "center", status = true, extra?: ReactNode) =>
    contact && primary ? <HeroActions contact={contact} primary={primary} now={now ?? new Date()} align={align} status={status} {...(desk ? { desk } : {})} {...(extra ? { extra } : {})} /> : null;

  if (layout === "plate") {
    // The owner's own hero picture is the plate (it leads nowhere); else the first project's cover.
    const own = hasImage(profile.hero) ? profile.hero : null;
    const picture = own ? (
      <div data-plate className={cn(plateFrame, plateRatio(own, theme.layout.canvas === "wide"))}>
        <MediaImage src={own.src} focal={own.focal} alt={own.alt} sizes={theme.layout.canvas === "wide" ? mediaSizes.workPlate : mediaSizes.column} priority={!preview} />
        {profile.motion ? <HeroMotion src={profile.motion.src} /> : null}
      </div>
    ) : (
      plate
    );
    return (
      <header
        className={cn(
          "poster-hero-timeline grid grid-cols-1 gap-x-6 gap-y-5 px-creator-gutter pt-10 text-start @prose:px-0",
          // Beside the plate the words stand at the foot of the first five columns.
          // Without a plate the words open the page: they start under the band an example page lays
          // over the top of the hero (its "Example" badge), never beneath it.
          picture ? "@work:grid-cols-12 @work:grid-rows-[minmax(0,1fr)_auto] @work:items-end @work:pt-6" : "@work:pt-24",
        )}
      >
        {/* Without a plate the portrait stays beside the role line in the reading column, not at the canvas's far end. */}
        <div className={cn("grid min-w-0 grid-cols-1 gap-3", picture ? "@work:col-span-5 @work:row-start-1 @work:gap-4" : "max-w-prose")}>
          {live ? (
            <div className="justify-self-start">
              <HeroLive block={live} />
            </div>
          ) : null}
          {/* Without a photo the initials take the portrait's place, as in the statement hero: the role line keeps its height and stays clear of a preview's badge. */}
          <div className="flex min-w-0 items-center justify-between gap-4">
            {profile.tagline ? (
              <p dir="auto" className={cn(pageSide, "min-w-0 text-small text-balance break-words text-creator-fg-muted")} {...aiText(profile, "tagline")}>
                {ltrIslands(profile.tagline)}
              </p>
            ) : (
              <span />
            )}
            <span className="relative size-avatar-lg shrink-0 overflow-hidden rounded-full bg-creator-surface-2 text-h3">
              {hasImage(profile.avatar) ? (
                <MediaImage src={profile.avatar.src} focal={profile.avatar.focal} alt={profile.avatar.alt} sizes={mediaSizes.thumb} />
              ) : (
                <Monogram name={profile.displayName} />
              )}
            </span>
          </div>
          <Name profile={profile} isRtl={isRtl} theme={theme} scale="plate" example={verifiedExample} />
        </div>
        {picture ? <div className="min-w-0 @work:col-span-7 @work:col-start-6 @work:row-span-2 @work:row-start-1">{picture}</div> : null}
        <div className={cn("grid min-w-0 grid-cols-1 justify-items-start gap-4", picture ? "@work:col-span-5 @work:col-start-1 @work:row-start-2" : "max-w-prose")}>
          {profile.bio ? (
            <p dir="auto" className={cn(pageSide, "line-clamp-3 w-full text-body-lg text-pretty break-words")} {...aiText(profile, "bio")}>
              {ltrIslands(profile.bio)}
            </p>
          ) : null}
          {actions("start")}
          <HeroShare title={profile.displayName} />
          {/* Numbers follow the action here: the work, the sentence and the button come first. */}
          {profile.stats?.length ? <Stats stats={profile.stats} start /> : null}
          {socials ? <Socials block={socials} plain={plain} start solid balance /> : null}
        </div>
      </header>
    );
  }

  if (layout === "statement") {
    const line = contact ? contactStatus(contact, now ?? new Date()) : null;
    // The wide canvas (P-08): the name across it, then the role line and the sentence in columns 1–7
    // and the numbers, the action and the profiles in 8–12, so the first screen is filled on both
    // sides. Each side is one box only there (below it, `contents`: no box, the same order); the grid
    // packs the second back up beside the first (dense). The words share one box so that a taller
    // box beside them grows their row, not the space between the role line and the sentence.
    return (
      // The live pill (a link, the header's only one) spans the canvas like the name.
      <header className="poster-hero-timeline grid grid-cols-1 justify-items-start gap-4 px-creator-gutter pt-10 text-start @prose:px-0 @work:grid-flow-row-dense @work:grid-cols-12 @work:gap-x-6 @work:gap-y-5 @work:pt-6 @work:[&>a]:col-span-12">
        {live ? <HeroLive block={live} /> : null}
        <div className={cn("flex min-w-0 items-center gap-4 @work:col-span-12", rise(0).className)} style={rise(0).style}>
          <span className="relative size-avatar-lg shrink-0 overflow-hidden rounded-full bg-creator-surface-2 text-h3">
            {hasImage(profile.avatar) ? <MediaImage src={profile.avatar.src} focal={profile.avatar.focal} alt={profile.avatar.alt} sizes={mediaSizes.thumb} /> : <Monogram name={profile.displayName} />}
          </span>
          {line ? <StatusLine text={line} /> : null}
        </div>
        <div className={cn("w-full min-w-0 @work:col-span-12", rise(1).className)} style={rise(1).style}>
          <Name profile={profile} isRtl={isRtl} theme={theme} scale="statement" example={verifiedExample} />
        </div>
        {profile.tagline || profile.bio ? (
          <div className="contents @work:col-span-7 @work:grid @work:content-start @work:gap-5">
            {profile.tagline ? (
              <p dir="auto" className={cn(pageSide, "w-full max-w-prose text-h3 leading-snug text-balance break-words", rise(2).className)} style={rise(2).style} {...aiText(profile, "tagline")}>
                {ltrIslands(profile.tagline)}
              </p>
            ) : null}
            {profile.bio ? (
              <p dir="auto" className={cn(pageSide, "w-full max-w-prose text-body-lg text-pretty break-words text-creator-fg-muted", rise(3).className)} style={rise(3).style} {...aiText(profile, "bio")}>
                {ltrIslands(profile.bio)}
              </p>
            ) : null}
          </div>
        ) : null}
        <div className="contents @work:col-span-5 @work:col-start-8 @work:grid @work:content-start @work:justify-items-start @work:gap-5 @work:justify-self-stretch">
          {profile.stats?.length ? <Stats stats={profile.stats} start /> : null}
          {/* Share closes the action's last line, beside the CV link when there is one, so the first project still
              shows on a phone's first screen (Tiefdruck at 390 × 844); with no action it stands on its own line. */}
          {actions("start", false, <HeroShare title={profile.displayName} className="w-auto flex-1" />) ?? <HeroShare title={profile.displayName} />}
          {socials ? (
            <div>
              <Socials block={socials} plain={plain} start solid balance />
            </div>
          ) : null}
        </div>
      </header>
    );
  }

  // A moving picture always shows in its own colors: toning a face on video into the page color
  // reads as a filter, not as a portrait.
  const treatment = !hasImage(photo) && !profile.logo ? "monogram" : layout === "logo" && !profile.logo ? "portrait" : layout === "duotone" && profile.motion ? "portrait" : layout;
  const start = treatment === "cinema" || treatment === "inset";
  // Something to tap stands in this hero. On a wide, low screen the picture gives way, so it is in the first view
  // (programme D4 item 1): landscape from 1024 px, the column only. A canvas page has its photo beside the words.
  const acts = !desk && (opening || Boolean(contact && primary));
  // Folio has the wide canvas (C-06): from layout.work its words and its picture stand side by side.
  const wideInset = treatment === "inset" && theme.layout.canvas !== "column";

  // The role line in small capitals; Arabic has no capitals and takes no letter-spacing.
  const role = "text-small font-semibold tracking-wide text-balance uppercase-latin";
  const lines = opening ? (
    // Opens with the page's actions (ADR 0094, audit item 1): the name, the role (spacing 2), the line about the
    // work (3), then the contact action and the opening links (6, 3 between them; on the canvas the Share row
    // closes them), then the profiles and under them the numbers (6). The groups stand apart, their lines close.
    <>
      {live ? <HeroLive block={live} /> : null}
      <div className={cn(live && "mt-3", rise(0).className) || undefined} style={rise(0).style}>
        <Name profile={profile} isRtl={isRtl} theme={theme} desk={desk} example={verifiedExample} />
      </div>
      {profile.tagline ? (
        <p dir="auto" className={cn(pageSide, "mt-2", role, rise(1).className)} style={rise(1).style} {...aiText(profile, "tagline")}>
          {ltrIslands(profile.tagline)}
        </p>
      ) : null}
      {afterTagline}
      {profile.bio ? (
        <p dir="auto" className={cn(pageSide, "mt-3 max-w-prose text-body-lg text-balance text-creator-fg-muted", rise(2).className)} style={rise(2).style} {...aiText(profile, "bio")}>
          {ltrIslands(profile.bio)}
        </p>
      ) : null}
      <div data-hero-links className="mt-6 grid w-full min-w-0 gap-3 text-start">
        {contact && primary ? <HeroActions contact={contact} primary={primary} now={now ?? new Date()} align="center" button={!echoed} {...(desk ? { desk } : {})} /> : null}
        {links}
      </div>
      {socials || profile.stats?.length ? (
        <div className={cn("mt-6 grid w-full min-w-0 justify-items-center gap-3", desk && "@work:justify-items-start")}>
          {socials ? <Socials block={socials} plain={plain} solid balance desk={desk} /> : null}
          {profile.stats?.length ? <Stats stats={profile.stats} desk={desk} /> : null}
        </div>
      ) : null}
    </>
  ) : (
    <>
      {live ? <HeroLive block={live} /> : null}
      {treatment === "logo" && profile.logo ? null : (
        <div className={rise(0).className} style={rise(0).style}>
          <Name profile={profile} isRtl={isRtl} theme={theme} compact={treatment === "inset"} desk={desk} example={verifiedExample} />
        </div>
      )}
      {profile.tagline ? (
        <p dir="auto" className={cn(pageSide, role, rise(1).className)} style={rise(1).style} {...aiText(profile, "tagline")}>
          {ltrIslands(profile.tagline)}
          {treatment === "frame" ? (
            <span aria-hidden className="poster-caret ms-1 text-creator-accent-text">
              ▍
            </span>
          ) : null}
        </p>
      ) : null}
      {profile.stats?.length ? <Stats stats={profile.stats} desk={desk} /> : null}
      {profile.bio ? (
        <p dir="auto" className={cn(pageSide, "max-w-prose text-body-lg text-balance text-creator-fg-muted", rise(2).className)} style={rise(2).style} {...aiText(profile, "bio")}>
          {ltrIslands(profile.bio)}
        </p>
      ) : null}
      {actions(start ? "start" : "center")}
      {socials ? (
        <div className="pt-2">
          <Socials block={socials} plain={plain} start={start} solid balance desk={desk} />
        </div>
      ) : null}
    </>
  );

  // Share, always there (ADR 0094, audit item 36): in the photo's top end corner (the start's mirror on Arabic
  // pages), after the h1 in the order of the page, below a label laid over the hero (a preview's or an example's).
  // A hero that opens with actions has none at all (the founder's choice, ADR 0094): nothing on its photo, nothing
  // under its actions; the compact bar offers Share once the hero has gone by. A canvas page without them keeps it at
  // the photo's corner. Folio's wide picture keeps it at its corner.
  const corner = opening ? null : (
    <div data-hero-share="corner" className={cn("absolute end-creator-gutter", banner ? "top-16" : "top-creator-gutter", wideInset && "@work:end-0")}>
      <ShareButton title={profile.displayName} className={heroShareButton} />
    </div>
  );

  // Studio: the name and lines sit low over the still, at the reading start.
  if (treatment === "cinema") {
    return (
      <header className="poster-hero-timeline relative grid">
        <div
          className={cn(
            "relative grid aspect-short max-h-dvh w-full content-end overflow-hidden @prose:rounded-t-creator-card",
            // At least 672 px on a laptop; long words make the box taller, and it never cuts them.
            acts && "@prose:lg:landscape:aspect-auto @prose:lg:landscape:max-h-none @prose:lg:landscape:min-h-[min(100dvh,calc(7*var(--spacing-24)))]",
          )}
        >
          {/* Only the still and its shade fade as the hero leaves; the name and lines over them keep full contrast. */}
          <div className="poster-hero-fade absolute inset-0">
            <Photo profile={profile} preview={preview} className="absolute! inset-0" imageClass="poster-settle" />
            <div aria-hidden className="absolute inset-0 bg-linear-to-t from-creator-bg from-10% to-transparent to-65%" />
          </div>
          <div className={cn("relative grid justify-items-start gap-3 px-creator-gutter pb-8 text-start", acts && "@prose:lg:landscape:pt-24")}>{lines}</div>
        </div>
        {corner}
      </header>
    );
  }

  // Below layout.prose a portrait photo opens the page edge to edge. Where it carries the colour along its top edge
  // (`hero.top`, ADR 0094), its frame paints that colour itself, so the box painted at the page's top edge is the photo's
  // top colour, one of the two boxes Safari 26 may tint its bars from (./browser-top.ts; the compact bar is the other).
  // It sits behind the opaque photo and fades with it.
  const stripTop = treatment === "portrait" ? phoneTop(profile, theme) : null;
  // A photo whose lower part matters fades only in its last band (`fade: "short"`): the portrait, mono and duotone heroes.
  const short = (treatment === "portrait" || treatment === "mono" || treatment === "duotone") && photo.fade === "short";
  // No focal point set: faces sit in the top third (as the media kit's clips), so the lower crop keeps that part.
  const face = acts && !photo.focal ? "@prose:lg:landscape:object-[50%_35%]" : undefined;
  const media =
    treatment === "monogram" ? (
      // No photo yet: a large monogram on the accent color, so a new page still feels finished.
      <div className="poster-hero-fade grid w-full justify-items-center pt-20 pb-24">
        <span className="relative size-avatar-2xl overflow-hidden rounded-full text-display">
          <Monogram name={profile.displayName} />
        </span>
      </div>
    ) : treatment === "logo" && profile.logo ? (
      <div className={cn("relative grid aspect-square w-full place-items-center overflow-hidden mask-b-from-55% mask-b-to-100% @prose:rounded-t-creator-card", acts && "@prose:lg:landscape:max-h-[calc(3*var(--spacing-24))]")}>
        {/* The blurred photo behind the logo fades as the hero leaves; the logo, the page's h1, stays whole. */}
        <div className="poster-hero-fade absolute inset-0">
          <MediaImage src={photo.src} focal={photo.focal} alt="" sizes={mediaSizes.column} priority={!preview} className="scale-lift blur-glass" />
          <div aria-hidden className="absolute inset-0 bg-creator-bg opacity-secondary" />
        </div>
        <h1 className={cn("relative w-3/5", acts && "@prose:lg:landscape:w-1/3")}>
          <span className="relative block aspect-square">
            <MediaImage src={profile.logo.src} alt={profile.displayName} sizes={mediaSizes.half} className="object-contain" />
          </span>
        </h1>
      </div>
    ) : treatment === "halo" ? (
      // Aura: the portrait inside a ring of the page's colors, turning slowly.
      <div className="poster-hero-fade grid w-full justify-items-center pt-16 pb-2">
        <span className="poster-arch-in relative grid size-avatar-2xl place-items-center @prose:size-avatar-2xl">
          <span aria-hidden className="poster-halo absolute -inset-2" />
          <span className="relative size-full rounded-full bg-creator-bg p-1">
            <Photo profile={profile} preview={preview} className="size-full rounded-full" />
          </span>
        </span>
      </div>
    ) : treatment === "inset" ? (
      // Folio: a framed picture with a margin, uncovering itself. On the wide canvas it stands in the
      // last six columns, beside the name.
      <div className={cn("poster-hero-fade w-full px-creator-gutter pt-creator-gutter @prose:px-0 @prose:pt-0", wideInset && "@work:col-span-6 @work:col-start-7 @work:row-start-1")}>
        <Photo profile={profile} preview={preview} className="poster-uncover aspect-portrait rounded-creator-card" />
      </div>
    ) : treatment === "frame" ? (
      // Signal: a square picture in four corner marks.
      <div className={cn("poster-hero-fade grid w-full justify-items-center pt-16 pb-2", acts && "@prose:lg:landscape:pt-8")}>
        <div className={cn("relative aspect-square w-3/5", acts && "@prose:lg:landscape:w-2/5")}>
          <span aria-hidden className="poster-corner poster-corner-ts" />
          <span aria-hidden className="poster-corner poster-corner-te" />
          <span aria-hidden className="poster-corner poster-corner-bs" />
          <span aria-hidden className="poster-corner poster-corner-be" />
          <Photo profile={profile} preview={preview} className="size-full rounded-creator-card" />
        </div>
      </div>
    ) : treatment === "arch" ? (
      // Bloom: the portrait in an arch, an outline arch offset behind it.
      <div className={cn("poster-hero-fade grid w-full justify-items-center pt-12 pb-2", acts && "@prose:lg:landscape:pt-6")}>
        <div className={cn("poster-arch-in relative w-3/4", acts && "@prose:lg:landscape:w-1/3")}>
          <span aria-hidden className="poster-arch-line rounded-t-full rounded-b-creator-card" />
          <Photo profile={profile} preview={preview} className="aspect-portrait rounded-t-full rounded-b-creator-card" />
        </div>
      </div>
    ) : (
      <div
        className={cn(
          // On the column the photo's top corners take the template's card radius (ADR 0094, audit item 31).
          "poster-hero-fade relative aspect-portrait w-full overflow-hidden",
          // The fade into the page: long by default; short where the photo's lower part matters (`fade: "short"`),
          // only its last spacing-6 band, which the name then overlaps.
          short ? "mask-b-from-80% mask-b-to-[calc(100%-var(--spacing-6))]" : "mask-b-from-45% mask-b-to-90%",
          "@prose:rounded-t-creator-card",
          treatment === "duotone" && "isolate bg-creator-bg",
          // A hero that opens with actions (ADR 0094, audit item 1): 4:5, but never taller than the screen less
          // 2 × spacing-24 (svh, so it does not jump while an in-app browser folds its bars). On most phones that is
          // the whole 4:5 photo, as before item 1 (the founder's choice: 2 × spacing-32 cut it too short on a phone
          // whose browser shows its bars), and the name, the line about the work and Shop still fit in the first
          // view. The source is cropped around its focal point. A short fade overlaps the name by spacing-10 less, and
          // the pages that ask for it open with a longer stack under the photo (a sentence of three lines in German, the
          // booking and its line), so its photo is never taller than the screen less 3 × spacing-24: the booking ends
          // inside the first view from 320 × 568 to 1024 × 768 (chili-page-app.spec), and a tall phone, where the 4:5
          // photo is shorter than the cap, keeps it whole.
          opening && (short ? "max-h-[calc(100svh-3*var(--spacing-24))]" : "max-h-[calc(100svh-2*var(--spacing-24))]"),
          // On a wide, low screen (programme D4 item 1) at most 448 px, so the first button is in the first view of a
          // laptop; min() keeps the cap above where the window is lower still, so no photo is ever taller than before.
          acts &&
            (short
              ? "@prose:lg:landscape:max-h-[min(calc(100svh-3*var(--spacing-24)),calc(4*var(--spacing-24)+var(--spacing-16)))]"
              : "@prose:lg:landscape:max-h-[min(calc(100svh-2*var(--spacing-24)),calc(4*var(--spacing-24)+var(--spacing-16)))]"),
          // A canvas page (ADR 0093): the photo in the last six columns, whole (no fade into the page, and none as the
          // hero leaves: it stands beside the words, which do not fade either), and never taller than the screen less
          // the room above and below it (it crops around its focal point).
          desk &&
            "poster-hero-hold @work:col-span-6 @work:col-start-7 @work:row-span-3 @work:row-start-1 @work:max-h-[max(calc(100dvh-var(--spacing-32)-var(--spacing-8)),calc(4*var(--spacing-24)))] @work:self-start @work:rounded-creator-card @work:mask-none",
          // The photo's top colour behind the photo, below layout.prose (where the browser's top area takes it too). Over
          // it, the page's own colour from a tenth of the way down: before the photo is there (a remote picture has no
          // blurred placeholder) or if it cannot load, the colour shows only as a short fade at the top edge, never as a
          // block where the photo will be. The photo covers both.
          stripTop && "max-sm:bg-(color:--hero-top) max-sm:bg-linear-to-b max-sm:from-transparent max-sm:to-creator-bg max-sm:to-10%",
        )}
        // The photo's measured top colour is page data: it reaches the frame as a custom property, as the theme's colours do.
        {...(stripTop ? { style: { "--hero-top": stripTop } as CSSProperties } : {})}
      >
        <MediaImage
          src={photo.src} focal={photo.focal}
          alt={photo.alt}
          sizes={desk ? deskSizes.heroPhoto : mediaSizes.column}
          priority={!preview}
          className={cn(heroTone(treatment, photo.tone), face)}
        />
        {/* A moving picture plays over the photo (the photo is its poster and its still version). */}
        {profile.motion ? <HeroMotion src={profile.motion.src} className={cn(treatment === "mono" && "grayscale", face)} /> : null}
      </div>
    );

  const below = treatment === "halo" || treatment === "inset" || treatment === "frame" || treatment === "arch";
  return (
    <header
      className={cn(
        "poster-hero-timeline relative grid",
        start ? "justify-items-stretch" : "justify-items-center text-center",
        wideInset && "@work:grid-cols-12 @work:items-end @work:gap-x-6 @work:pt-16",
        // A canvas page (ADR 0093): the hero's twelve columns and three rows (room, words, room), so the words
        // stand level with the photo's middle. The header keeps its box: the bar and the fade still follow it.
        desk && "@work:col-span-12 @work:col-start-1 @work:row-span-3 @work:row-start-1 @work:grid-cols-subgrid @work:grid-rows-subgrid @work:justify-items-stretch @work:text-start",
      )}
    >
      {media}
      <div
        className={cn(
          "relative grid gap-3 px-creator-gutter",
          start ? "justify-items-start text-start @prose:px-0" : "justify-items-center",
          below ? "pt-6" : (treatment === "logo" && profile.logo) || short ? "-mt-6" : treatment === "monogram" ? "-mt-12" : "-mt-16",
          // Where the picture is low (above), the name comes up to the end of a short fade: the button stays in view.
          acts && short && "@prose:lg:landscape:-mt-10",
          // Its groups set their own spacing, and its links take the column's width in every language (a box
          // centred in the header would shrink to its words): from layout.prose without the gutter, as the sections
          // below drop it, so the opening links are as wide as every link under them.
          opening && "w-full gap-0 @prose:px-0",
          // A canvas page: the words in the first five columns, beside the photo.
          desk && "@work:col-span-5 @work:col-start-1 @work:row-start-2 @work:mt-0 @work:justify-items-start @work:px-0",
          // Folio on the wide canvas (C-06): the words in the first six columns, at the picture's foot.
          wideInset && "@work:col-span-6 @work:col-start-1 @work:row-start-1 @work:pt-0 @work:pb-2",
        )}
      >
        {lines}
      </div>
      {corner}
    </header>
  );
}

/** The hero's Share button (ADR 0094, audit item 36): 44 px, on the page's own fill, a hairline, the template's radius. */
const heroShareButton = "rounded-creator-button border border-creator-line bg-creator-bg";

/**
 * Share in the flow of a hero (ADR 0094, audit item 36): a hairline, then the button at the line's end. Where no photo
 * corner holds it: the heroes whose words open the page (plate, statement, strip, title block, README) and the canvas
 * from layout.work. It closes the actions, so the profiles' row stays a row of profiles to follow.
 */
export function HeroShare({ title, className, style }: { title: string; className?: string | undefined; style?: CSSProperties | undefined }) {
  return (
    <div data-hero-share="row" className={cn("flex w-full min-w-0 items-center gap-4", className)} style={style}>
      <span aria-hidden className="h-px min-w-6 flex-1 bg-creator-line" />
      <ShareButton title={title} className={heroShareButton} />
    </div>
  );
}

/** True when the words of `label` stand in `name` (case and accents aside): a button showing `label` may be named `name` (WCAG 2.5.3). */
const namedBy = (label: string, name: string): boolean => {
  const fold = (text: string) => text.normalize("NFKD").replace(/\p{M}+/gu, "").toLocaleLowerCase();
  return fold(name).includes(fold(label));
};

/**
 * The link the profile names for the bar (`profile.barAction`, ADR 0094, audit item 21): a small text button in the
 * accent, 32 px to the eye and 48 px to a finger (a 2 × 8 px extension inside the bar's 56). It shows the link's own
 * short words (`barLabel`), else its title, and is named by its title ("Shop BUCHAN"), which holds the words it shows
 * (else they come first, WCAG 2.5.3). Narrower than 360 px (`@phone`) its icon takes the words' place. Marked as the
 * block's (`data-block`), so a tap counts for the link.
 */
function BarLink({ link }: { link: BlockOf<"link"> }) {
  const label = link.barLabel ?? link.title;
  const name = namedBy(label, link.title) ? link.title : `${label} · ${link.title}`;
  return (
    <a
      href={link.url}
      data-bar-action
      data-block={link.id}
      aria-label={name}
      className={cn(
        "inline-flex h-control-sm max-w-2/5 shrink-0 items-center justify-center gap-2 rounded-creator-button bg-creator-accent px-3 text-small font-semibold text-creator-accent-fg data-twin:hidden",
        pressable,
        "before:absolute before:inset-x-0 before:-inset-y-2",
      )}
    >
      <BarActionGlyph primary={{ label, url: link.url, ...(link.icon ? { icon: link.icon } : {}) }} from="phone" />
      <span dir="auto" className="truncate @max-phone:sr-only">
        {label}
      </span>
    </a>
  );
}

/**
 * The compact bar (ADR 0094, audit item 21): solid, in the page's own colour with a hairline at its foot, across the
 * window, its row in the page's column (from layout.work in the wide canvas). It fades in once the hero's end has
 * passed under it (`BarRevealIsland`, `poster-bar`): never tied to the scroll, never caught half there, the same in
 * every browser; with reduced motion it simply appears.
 *
 * Start: the avatar and the name, one button back to the top. End: the link the profile names (`barAction`), else
 * the contact block's primary action, then Share. A named landmark (ADR 0094, audit item 36), heard only while it
 * shows: hidden, it is out of the accessibility tree with everything in it. Laufbahn draws its own bar, on ink
 * (./laufbahn-bar.tsx).
 */
export function PosterBar({
  profile,
  link,
  primary,
  primaryBlock,
  wide = false,
  page = true,
  top = null,
}: {
  profile: Profile;
  /** The link the profile names for the bar (`barLink`); it wins over the contact block's action. */
  link?: BlockOf<"link"> | null | undefined;
  primary?: Primary | null | undefined;
  /** The id of the contact block the primary action comes from (its block mark). */
  primaryBlock?: string | undefined;
  /** The wide canvas (wide, full or the canvas desktop): from layout.work the row is as wide as its content. */
  wide?: boolean | undefined;
  /** A page in the window (not the dashboard's preview): the document keeps the bar's band clear for focus. */
  page?: boolean | undefined;
  /**
   * The colour along a portrait photo's top edge where the browser's top takes it on a phone (`phoneTop`,
   * ./browser-top.ts), else null. While the bar is away it paints that colour below layout.prose, not the page's.
   */
  top?: string | null | undefined;
}) {
  const t = useTranslations("creator");
  return (
    <div className="pointer-events-none sticky top-0 layer-sticky h-0">
      <section
        aria-label={t("quickAccess")}
        data-poster-bar={page ? "" : undefined}
        className={cn(
          "poster-bar pointer-events-auto relative border-b border-creator-line bg-creator-bg",
          // The bar sticks at the page's top edge, where Safari 26 may take its colour for the browser's top even while
          // the bar is away (./browser-top.ts). Away (hidden, transparent) on a phone it paints the photo's top colour
          // there, so nobody sees it; shown, or holding focus, it is the page's own colour again (`poster-bar` keeps
          // the page's colour until the bar has faded out).
          top && "max-sm:not-data-bar-shown:not-focus-within:bg-(color:--hero-top)",
        )}
        // The photo's measured top colour is page data: it reaches the bar as a custom property, as it reaches the frame.
        {...(top ? { style: { "--hero-top": top } as CSSProperties } : {})}
      >
        <div className={cn("mx-auto flex h-control-xl max-w-creator items-center gap-3 ps-creator-gutter pe-2", wide && "@work:box-content @work:max-w-work @work:px-creator-gutter")}>
          <BarTopIsland
            label={t("backToTop", { name: profile.displayName })}
            className={cn("me-auto flex min-h-touch-target min-w-0 items-center gap-3 rounded-creator-button text-start", pressable)}
          >
            <span className="relative size-control-sm shrink-0 overflow-hidden rounded-full bg-creator-surface-2 text-small">
              {hasImage(profile.avatar) ? (
                <MediaImage src={profile.avatar.src} focal={profile.avatar.focal} alt="" sizes={mediaSizes.thumb} />
              ) : (
                // The initials are a picture of the owner, drawn as generated content (as the media kit's bar does): as
                // text they would join the button's visible words ("MB Mila Berg") and leave its name ("Mila Berg, back to
                // top") behind them (WCAG 2.5.3). The same pixels as Monogram.
                <span
                  aria-hidden
                  data-initials={initials(profile.displayName)}
                  className="absolute inset-0 grid place-items-center bg-creator-accent font-creator-display text-creator-accent-fg after:content-[attr(data-initials)]"
                />
              )}
            </span>
            <span dir="auto" className={cn(pageSide, "block min-w-0 truncate text-body font-semibold")} {...aiText(profile, "displayName")}>
              {profile.displayName}
            </span>
          </BarTopIsland>
          {link ? (
            <BarLink link={link} />
          ) : primary ? (
            // Phones (audit C-08): the action's icon in a filled touch target, named by its whole label, so
            // neither the name nor the action is cut short; wider: the label itself.
            <a
              href={primary.url}
              data-bar-action
              data-block={primaryBlock}
              className={cn(
                "inline-flex min-h-touch-target w-touch-target shrink-0 items-center justify-center rounded-creator-button bg-creator-accent text-small font-semibold text-creator-accent-fg @prose:w-auto @prose:max-w-2/5 @prose:px-4",
                pressable,
              )}
            >
              <BarActionGlyph primary={primary} />
              <span dir="auto" className="@max-prose:sr-only @prose:truncate">
                {primary.label}
              </span>
            </a>
          ) : null}
          <ShareButton title={profile.displayName} />
        </div>
        <BarRevealIsland twin={link?.id} />
      </section>
    </div>
  );
}

/** The colour treatment of the hero photo: toned (duotone), grey (mono) or as it is. */
function heroTone(treatment: string, tone: "light" | "dark" | undefined): string | undefined {
  if (treatment === "duotone") return cn("grayscale contrast-125", tone === "light" ? "mix-blend-multiply" : "mix-blend-screen");
  return treatment === "mono" ? "grayscale" : undefined;
}
