import { hasImage, type AiProfileField, type BlockOf, type Page } from "@linkyo/blocks";
import { contactStatus } from "@linkyo/blocks/project";
import { creatorTokens, tokens } from "@linkyo/tokens";
import { PAIRING_IDS, type ResolvedCreatorTheme } from "@linkyo/tokens/creator";
import { cn, Icon } from "@linkyo/ui";
import { BadgeCheck, FileText } from "lucide-react";
import { useTranslations } from "next-intl";
import type { CSSProperties, ReactNode } from "react";

import { MediaImage, mediaSizes, Monogram, PlatformGlyph, platformName } from "../shared/creator-kit";
import { LinkIconGlyph } from "../shared/link-icons";
import { deskSizes } from "../shared/platforms";
import { HeroMotion } from "../shared/motion";
import { ltrIslands } from "../shared/ltr-islands";
import { BarActionGlyph } from "./bar-action-glyph";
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
          <Icon icon={BadgeCheck} size="lg" label={t(example ? "verifiedExample" : "verified")} />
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
        // In a hero that starts at the reading edge the first number stands on that edge too.
        <div key={stat.label} className={cn("flex min-w-0 flex-col-reverse gap-1", start ? "items-start px-4 first:ps-0 @prose:px-6" : "items-center px-2", desk && !start && "@work:items-start @work:px-6 @work:first:ps-0")}>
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
 * A page without a contact block has no such row: nothing is promoted in its place.
 */
export function HeroActions({
  contact,
  primary,
  now,
  align,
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
  return (
    <div
      data-hero-actions
      data-block={contact.id}
      className={cn("grid w-full grid-cols-1 gap-3", align === "start" ? "justify-items-start" : "justify-items-center", desk && "@work:justify-items-start", className)}
      style={style}
    >
      {line ? <StatusLine text={line} /> : null}
      <div className={cn("flex w-full flex-wrap items-center gap-x-5 gap-y-1", align === "start" ? "justify-start" : "justify-center", desk && "@work:justify-start")}>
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
        {cv ? (
          <a
            href={cv.url}
            className="inline-flex min-h-touch-target items-center gap-2 rounded-xs text-small font-semibold text-creator-accent-text transition-colors duration-micro hover:text-creator-fg focus-visible:focus-ring"
          >
            <Icon icon={FileText} size="sm" className="shrink-0" />
            <span dir="auto">{cv.label?.trim() ? cv.label : t(isPdf(cv.url) ? "portfolio.cvPdf" : "portfolio.cv")}</span>
          </a>
        ) : null}
        {extra}
      </div>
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
 * in its place.
 */
export function PosterHero({
  profile,
  socials,
  live,
  theme,
  preview,
  contact,
  primary,
  now,
  plate,
  desk = false,
  verifiedExample = false,
}: {
  profile: Profile;
  socials: BlockOf<"socials"> | undefined;
  live?: BlockOf<"live"> | undefined;
  theme: ResolvedCreatorTheme;
  preview: boolean;
  /** The page's contact block, and its primary action (`primaryAction`): both or neither. */
  contact?: Contact | undefined;
  primary?: Primary | null | undefined;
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
}) {
  const isRtl = profile.locale === "ar";
  const photo = profile.hero ?? profile.avatar;
  const layout = theme.layout.hero;
  const plain = theme.layout.socials === "plain";
  const enter = theme.layout.motion === "reveal";
  // Each line of the hero rises in after the one before (newer templates only).
  const rise = (index: number) => (enter ? { className: "poster-rise", style: { "--poster-i": index } as CSSProperties } : { className: undefined, style: undefined });
  const actions = (align: "start" | "center", index: number, status = true) =>
    contact && primary ? (
      <HeroActions contact={contact} primary={primary} now={now ?? new Date()} align={align} status={status} className={rise(index).className} style={rise(index).style} {...(desk ? { desk } : {})} />
    ) : null;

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
          {actions("start", 0)}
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
          {actions("start", 4, false)}
          {socials ? (
            <div className={rise(5).className} style={rise(5).style}>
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
  // Folio has the wide canvas (C-06): from layout.work its words and its picture stand side by side.
  const wideInset = treatment === "inset" && theme.layout.canvas !== "column";

  const lines = (
    <>
      {live ? <HeroLive block={live} /> : null}
      {treatment === "logo" && profile.logo ? null : (
        <div className={rise(0).className} style={rise(0).style}>
          <Name profile={profile} isRtl={isRtl} theme={theme} compact={treatment === "inset"} desk={desk} example={verifiedExample} />
        </div>
      )}
      {profile.tagline ? (
        <p dir="auto" className={cn(pageSide, "text-small font-semibold tracking-wide text-balance uppercase", rise(1).className)} style={rise(1).style} {...aiText(profile, "tagline")}>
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
      {actions(start ? "start" : "center", 3)}
      {socials ? (
        <div className={cn("pt-2", rise(3).className)} style={rise(3).style}>
          <Socials block={socials} plain={plain} start={start} solid balance desk={desk} />
        </div>
      ) : null}
    </>
  );

  // Studio: the name and lines sit low over the still, at the reading start.
  if (treatment === "cinema") {
    return (
      <header className="poster-hero-timeline grid">
        <div className="poster-hero-fade relative grid aspect-short max-h-dvh w-full content-end overflow-hidden @prose:rounded-t-xl">
          <Photo profile={profile} preview={preview} className="absolute! inset-0" imageClass="poster-settle" />
          <div aria-hidden className="absolute inset-0 bg-linear-to-t from-creator-bg from-10% to-transparent to-65%" />
          <div className="relative grid justify-items-start gap-3 px-creator-gutter pb-8 text-start">{lines}</div>
        </div>
      </header>
    );
  }

  const media =
    treatment === "monogram" ? (
      // No photo yet: a large monogram on the accent color, so a new page still feels finished.
      <div className="poster-hero-fade grid w-full justify-items-center pt-20 pb-24">
        <span className="relative size-avatar-2xl overflow-hidden rounded-full text-display">
          <Monogram name={profile.displayName} />
        </span>
      </div>
    ) : treatment === "logo" && profile.logo ? (
      <div className="poster-hero-fade relative grid aspect-square w-full place-items-center overflow-hidden mask-b-from-55% mask-b-to-100% @prose:rounded-t-xl">
        <MediaImage src={photo.src} focal={photo.focal} alt="" sizes={mediaSizes.column} priority={!preview} className="scale-lift blur-glass" />
        <div aria-hidden className="absolute inset-0 bg-creator-bg opacity-secondary" />
        <h1 className="relative w-3/5">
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
      <div className="poster-hero-fade grid w-full justify-items-center pt-16 pb-2">
        <div className="relative aspect-square w-3/5">
          <span aria-hidden className="poster-corner poster-corner-ts" />
          <span aria-hidden className="poster-corner poster-corner-te" />
          <span aria-hidden className="poster-corner poster-corner-bs" />
          <span aria-hidden className="poster-corner poster-corner-be" />
          <Photo profile={profile} preview={preview} className="size-full rounded-creator-card" />
        </div>
      </div>
    ) : treatment === "arch" ? (
      // Bloom: the portrait in an arch, an outline arch offset behind it.
      <div className="poster-hero-fade grid w-full justify-items-center pt-12 pb-2">
        <div className="poster-arch-in relative w-3/4">
          <span aria-hidden className="poster-arch-line rounded-t-full rounded-b-creator-card" />
          <Photo profile={profile} preview={preview} className="aspect-portrait rounded-t-full rounded-b-creator-card" />
        </div>
      </div>
    ) : (
      <div
        className={cn(
          "poster-hero-fade relative aspect-portrait w-full overflow-hidden mask-b-from-45% mask-b-to-90% @prose:rounded-t-xl",
          treatment === "duotone" && "isolate bg-creator-bg",
          // A canvas page (ADR 0093): the photo in the last six columns, whole (no fade into the page),
          // and never taller than the screen less the room above and below it (it crops around its focal point).
          desk &&
            "@work:col-span-6 @work:col-start-7 @work:row-span-4 @work:row-start-1 @work:max-h-[max(calc(100dvh-var(--spacing-32)-var(--spacing-8)),calc(4*var(--spacing-24)))] @work:self-start @work:rounded-creator-card @work:mask-none",
        )}
      >
        <MediaImage
          src={photo.src} focal={photo.focal}
          alt={photo.alt}
          sizes={desk ? deskSizes.heroPhoto : mediaSizes.column}
          priority={!preview}
          className={heroTone(treatment, photo.tone)}
        />
        {/* A moving picture plays over the photo (the photo is its poster and its still version). */}
        {profile.motion ? <HeroMotion src={profile.motion.src} className={treatment === "mono" ? "grayscale" : undefined} /> : null}
      </div>
    );

  const below = treatment === "halo" || treatment === "inset" || treatment === "frame" || treatment === "arch";
  return (
    <header
      className={cn(
        "poster-hero-timeline grid",
        start ? "justify-items-stretch" : "justify-items-center text-center",
        wideInset && "@work:grid-cols-12 @work:items-end @work:gap-x-6 @work:pt-16",
        // A canvas page (ADR 0093): the hero's twelve columns and four rows, shared with the opening links
        // the page sets under the words (rows: room, words, links, room, so the two stand level with the
        // photo's middle). The header keeps its box: the bar and the fade still follow it.
        desk && "@work:col-span-12 @work:col-start-1 @work:row-span-4 @work:row-start-1 @work:grid-cols-subgrid @work:grid-rows-subgrid @work:justify-items-stretch @work:text-start",
      )}
    >
      {media}
      <div
        className={cn(
          "relative grid gap-3 px-creator-gutter",
          start ? "justify-items-start text-start @prose:px-0" : "justify-items-center",
          below ? "pt-6" : treatment === "logo" && profile.logo ? "-mt-6" : treatment === "monogram" ? "-mt-12" : "-mt-16",
          // A canvas page: the words in the first five columns, beside the photo.
          desk && "@work:col-span-5 @work:col-start-1 @work:row-start-2 @work:mt-0 @work:justify-items-start @work:px-0",
          // Folio on the wide canvas (C-06): the words in the first six columns, at the picture's foot.
          wideInset && "@work:col-span-6 @work:col-start-1 @work:row-start-1 @work:pt-0 @work:pb-2",
        )}
      >
        {lines}
      </div>
    </header>
  );
}

/**
 * Compact bar that slides in once the hero has scrolled away: avatar, name, share; on a page with a
 * contact block also its primary action, as a small filled button before the share button.
 * Driven by the hero's view timeline; browsers without scroll-driven animations never show it.
 * Laufbahn draws its own bar, on ink (./laufbahn-bar.tsx).
 */
export function PosterBar({
  profile,
  primary,
  primaryBlock,
}: {
  profile: Profile;
  primary?: Primary | null | undefined;
  /** The id of the contact block the primary action comes from (its block mark). */
  primaryBlock?: string | undefined;
}) {
  return (
    <div className="pointer-events-none sticky top-0 layer-sticky h-0">
      <div className="poster-bar pointer-events-auto relative flex h-control-xl items-center gap-3 border-b border-creator-line ps-creator-gutter pe-2 bg-creator-glass backdrop-blur-glass">
        <span className="relative size-control-sm shrink-0 overflow-hidden rounded-full bg-creator-surface-2 text-small">
          {hasImage(profile.avatar) ? <MediaImage src={profile.avatar.src} focal={profile.avatar.focal} alt="" sizes={mediaSizes.thumb} /> : <Monogram name={profile.displayName} />}
        </span>
        <p dir="auto" className={cn(pageSide, "min-w-0 flex-1 truncate text-body font-semibold")} {...aiText(profile, "displayName")}>
          {profile.displayName}
        </p>
        {primary ? (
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
    </div>
  );
}

/** The colour treatment of the hero photo: toned (duotone), grey (mono) or as it is. */
function heroTone(treatment: string, tone: "light" | "dark" | undefined): string | undefined {
  if (treatment === "duotone") return cn("grayscale contrast-125", tone === "light" ? "mix-blend-multiply" : "mix-blend-screen");
  return treatment === "mono" ? "grayscale" : undefined;
}
