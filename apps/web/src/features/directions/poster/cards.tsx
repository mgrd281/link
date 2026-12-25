import type { BlockOf } from "@linkyo/blocks";
import { hasImage } from "@linkyo/blocks/rules";
import type { CreatorButtonStyle } from "@linkyo/tokens";
import { cn, Icon, icons, PlatformIcon } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { siYoutubeshorts } from "simple-icons";

import { linkStyleClasses } from "@/features/creator/link-button";

import { LinkGlyph, MediaImage, mediaSizes, Monogram, PlatformGlyph, platformName, useCreatorFormat } from "../shared/creator-kit";
import { ClickToLoad, NewsletterForm, type FanForm } from "../shared/islands";
import { ClipMotion } from "../shared/motion";
import { deskRow, deskSizes } from "../shared/platforms";
import { RailButtons } from "../shared/rail-buttons";
import { ScrollRegion } from "../shared/scroll-region";
import { linkGlyph } from "../shared/link-icons";
import { loadsPlayer, providerOf } from "../shared/providers";
import { ltrIslands } from "../shared/ltr-islands";
import { brandColumns, DESK_COLUMNS, galleryDesk, productColumns, SHORTS_ROW, videoDesk } from "./desk";
import { LinkCode } from "./link-code";
import { LiveNextRow } from "./live";
import { platformLabel, releaseStatus, type ReleaseStatus, type Say } from "./release";
import { linkDestination, RAIL_THRESHOLD, type RowBlock } from "./sections";
import { cardHover, deskZoom, displayStyle, pageSide, pressable, railFrame, railTrack, type HeadingTag } from "./styles";

/** A creator page whose fan list takes sign-ups (ADR 0122): what every sign-up block's form needs but its own id. */
export type FanPage = Omit<FanForm, "block">;

/** Paid or commission links are labelled as advertising (DE: "Anzeige"). */
export function AdLabel({ className }: { className?: string }) {
  const t = useTranslations("creator");
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded-full border border-current px-2 text-caption font-semibold tracking-wide uppercase", className)}>
      {t("ad")}
    </span>
  );
}

/** Artwork on the start side, title + subtitle beside it. The core Poster card. */
export function MediaRow({
  href,
  image,
  title,
  subtitle,
  status,
  trailing,
  surface,
  ad = false,
  className,
}: {
  href: string;
  image: { src: string; alt: string; focal?: readonly [number, number] | undefined };
  title: string;
  subtitle?: ReactNode;
  /** A line of its own under the subtitle, never clamped (a release's countdown, ADR 0099). Nothing is drawn without it. */
  status?: ReactNode;
  trailing?: ReactNode;
  surface: string;
  ad?: boolean | undefined;
  className?: string | undefined;
}) {
  return (
    <a href={href} className={cn("group flex items-center overflow-hidden rounded-creator-card", surface, pressable, className)}>
      <span className="relative aspect-square w-24 shrink-0 self-stretch @prose:w-32">
        <MediaImage src={image.src} focal={image.focal} alt={image.alt} sizes={mediaSizes.cover} />
      </span>
      <span className="grid min-w-0 flex-1 gap-0.5 px-4 py-3">
        <span dir="auto" className={cn(pageSide, "line-clamp-2 text-body-lg leading-snug font-semibold rtl:leading-normal")}>{title}</span>
        {subtitle || ad ? (
          <span className="flex min-w-0 items-center gap-2 text-body text-creator-fg-muted">
            {subtitle ? <span dir="auto" className={cn(pageSide, "line-clamp-2")}>{typeof subtitle === "string" ? ltrIslands(subtitle) : subtitle}</span> : null}
            {ad ? <AdLabel /> : null}
          </span>
        ) : null}
        {status ?? null}
      </span>
      {trailing ? <span className="shrink-0 pe-4">{trailing}</span> : null}
    </a>
  );
}

/** The translator the release helpers take (poster/release.ts), over this file's `creator` words. */
function useSay(): Say {
  const t = useTranslations("creator");
  return (key, values) => t(key as never, values as never);
}

/**
 * A release's status as a line of its own (the short list's third line, the rail card's line under its subtitle):
 * "ERSCHEINT AM 5. FEB. · NOCH 3 TAGE". Plain text drawn on the server from the render's `now`: nothing ticks.
 */
function ReleaseTime({ status }: { status: ReleaseStatus }) {
  return (
    <time dateTime={status.dateTime} data-release={status.phase} className={cn(pageSide, "text-caption font-semibold tracking-wide text-creator-accent-text uppercase")}>
      {status.text}
    </time>
  );
}

/**
 * Every service of a release, each named by its platform. Announced "Auf Spotify anhören", or "Auf Spotify vorab
 * speichern" while pre-save is active (ADR 0099); either name contains the visible one (WCAG 2.5.3).
 */
function PlatformLinks({ block, presave }: { block: BlockOf<"music">; presave: boolean }) {
  const say = useSay();
  return (
    <ul className="grid grid-cols-2 gap-2 @prose:grid-cols-3">
      {block.links.map((link) => (
        <li key={link.platform} className="min-w-0">
          <a
            href={link.url}
            aria-label={platformLabel(link.platform, presave, say)}
            className={cn("flex h-control-lg min-w-0 items-center gap-2 rounded-creator-button border border-creator-line bg-creator-surface px-2 text-small font-medium @preview:px-3", pressable)}
          >
            <PlatformGlyph platform={link.platform} size="sm" />
            <span className="truncate">{platformName(link.platform)}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/**
 * The highlighted release: big artwork, the title set like the name, every platform one tap away. Its caption says
 * when it comes out ("Single · Erscheint am 5. Feb. · noch 3 Tage") until release day, then "Out now" as always. While
 * pre-save is active, "Wo möchtest du vorab speichern?" stands over the buttons, as in the short list, so everyone reads
 * what their names announce; otherwise the buttons stand alone, markup unchanged.
 */
export function FeaturedRelease({ block, surface, heading: Heading, now }: { block: BlockOf<"music">; surface: string; heading: HeadingTag; now: Date }) {
  const t = useTranslations("creator");
  const status = releaseStatus(block, now, useLocale(), useSay());
  return (
    <article className={cn("overflow-hidden rounded-creator-card", surface)}>
      <div className="relative aspect-square">
        <MediaImage src={block.cover.src} focal={block.cover.focal} alt={block.cover.alt} sizes={mediaSizes.column} />
      </div>
      <div className="grid gap-4 p-4 @prose:p-5">
        <div className="grid gap-1">
          <p className="text-caption font-semibold tracking-wide text-creator-accent-text uppercase">
            {/* Three children, as before this feature: released and undated captions keep their markup byte for byte. */}
            {t(`kind.${block.kind}`)} · {status ? <time dateTime={status.dateTime} data-release={status.phase}>{status.text}</time> : t("outNow")}
          </p>
          <Heading dir="auto" className={cn(pageSide, "font-creator-display text-h1 leading-none")} style={displayStyle}>
            {block.title}
          </Heading>
          <p dir="auto" className={cn(pageSide, "text-body text-creator-fg-muted")}>{block.artist}</p>
        </div>
        {status?.presave ? (
          <div className="grid gap-3">
            <p className="text-small text-creator-fg-muted">{t("release.choosePresave")}</p>
            <PlatformLinks block={block} presave />
          </div>
        ) : (
          <PlatformLinks block={block} presave={false} />
        )}
      </div>
    </article>
  );
}

/**
 * A release in a short list: opens in place to show where to listen (or to pre-save, while that is active).
 * Native <details>: works without JavaScript, keyboard and screen readers included. Until release day its status is a
 * third line in the summary, visible while closed.
 */
function ReleaseRow({ block, surface, now }: { block: BlockOf<"music">; surface: string; now: Date }) {
  const t = useTranslations("creator");
  const status = releaseStatus(block, now, useLocale(), useSay());
  return (
    <details className={cn("group/release overflow-hidden rounded-creator-card has-[summary:focus-visible]:focus-ring", surface)}>
      <summary className="flex cursor-pointer list-none items-center outline-none [&::-webkit-details-marker]:hidden">
        <span className="relative aspect-square w-24 shrink-0 self-stretch @prose:w-32">
          <MediaImage src={block.cover.src} focal={block.cover.focal} alt={block.cover.alt} sizes={mediaSizes.cover} />
        </span>
        <span className="grid min-w-0 flex-1 gap-0.5 px-4 py-3">
          <span dir="auto" className={cn(pageSide, "line-clamp-2 text-body-lg leading-snug font-semibold rtl:leading-normal")}>{block.title}</span>
          <span dir="auto" className={cn(pageSide, "truncate text-body text-creator-fg-muted")}>
            {block.artist} · {t(`kind.${block.kind}`)}
          </span>
          {status ? <ReleaseTime status={status} /> : null}
        </span>
        <span className="grid size-touch-target shrink-0 place-items-center pe-2">
          <Icon icon={icons.expand} size="md" className="transition-transform duration-standard ease-standard group-open/release:rotate-180 motion-reduce:transition-none" />
        </span>
      </summary>
      <div className="grid gap-3 p-3 pt-0 @prose:p-4 @prose:pt-0">
        <p className="pt-3 text-small text-creator-fg-muted">{status?.presave ? t("release.choosePresave") : t("chooseService")}</p>
        <PlatformLinks block={block} presave={status?.presave ?? false} />
      </div>
    </details>
  );
}

/**
 * One media row for any row block. In a rail, releases link straight to their first service; until release day their
 * status is a line of its own under the subtitle, so a long artist name can never clip it.
 */
function RowCard({ block, surface, inRail, now }: { block: RowBlock; surface: string; inRail: boolean; now: Date }) {
  const t = useTranslations("creator");
  const locale = useLocale();
  const say = useSay();
  const className = inRail ? "h-full" : undefined;
  if (block.type === "music") {
    const first = block.links[0];
    if (!inRail || !first) return <ReleaseRow block={block} surface={surface} now={now} />;
    const status = releaseStatus(block, now, locale, say);
    return (
      <MediaRow
        href={first.url}
        image={block.cover}
        title={block.title}
        subtitle={`${block.artist} · ${t(`kind.${block.kind}`)}`}
        status={status ? <ReleaseTime status={status} /> : undefined}
        surface={surface}
        className={className}
      />
    );
  }
  if (block.type === "card") {
    return <MediaRow href={block.url} image={block.image} title={block.title} subtitle={block.description} surface={surface} ad={block.affiliate} className={className} />;
  }
  if (!block.thumbnail) return null;
  return <MediaRow href={block.url} image={block.thumbnail} title={block.title} subtitle={<bdi dir="ltr">{linkDestination(block.url)}</bdi>} surface={surface} ad={block.affiliate} className={className} />;
}

/**
 * A run of media rows. A few stack; from RAIL_THRESHOLD on they become a two-row rail that swipes
 * sideways (the next column peeks in), so long lists of episodes or mixes don't push everything down.
 */
export function RowGroup({ blocks, surface, label, now }: { blocks: RowBlock[]; surface: string; label: string; now: Date }) {
  const t = useTranslations("creator");
  if (blocks.length < RAIL_THRESHOLD) {
    return (
      <div className="grid gap-2">
        {blocks.map((block) => (
          // Each row names its block (renderer.tsx, block marks) in a box that takes no room.
          <div key={block.id} data-block={block.id} className="contents">
            <RowCard block={block} surface={surface} inRail={false} now={now} />
          </div>
        ))}
      </div>
    );
  }
  return (
    <div role="region" aria-label={t("scroller", { title: label })} tabIndex={0} className={railFrame}>
      <ul className={cn("grid auto-cols-[86%] grid-flow-col grid-rows-2 gap-3 @prose:auto-cols-[72%]", railTrack)}>
        {blocks.map((block) => (
          <li key={block.id} data-block={block.id} className="min-w-0 snap-start">
            <RowCard block={block} surface={surface} inRail now={now} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Duration({ seconds, className }: { seconds: number; className?: string }) {
  const locale = useLocale();
  const f = useCreatorFormat(locale);
  return (
    <span className={cn("rounded-full bg-creator-glass px-2 py-0.5 text-caption text-creator-fg tabular-nums backdrop-blur-glass", className)}>{f.duration(seconds)}</span>
  );
}

const PROVIDER_NAMES = { youtube: "YouTube", vimeo: "Vimeo", tiktok: "TikTok", instagram: "Instagram", upload: "Linkyo" } as const;
const providerName = (video: BlockOf<"video">) => PROVIDER_NAMES[video.provider];
/** A card that plays here after a tap (YouTube, not set to open the platform): the cards the privacy notice speaks of. */
const playsHere = (video: BlockOf<"video">) => loadsPlayer(providerName(video)) && video.playback !== "external";

/**
 * A small video card's one chip (audit item 47): the company it plays from, then how long it runs
 * ("YouTube · 8:05"), where a second chip in the top corner said "From YouTube" over the picture. Read
 * left to right in Arabic too, like a code. `narrow`: a canvas lead, whose full card from layout.work
 * names the company in its sentence, so from there the chip keeps only the duration.
 */
function SourceChip({ source, seconds, narrow = false }: { source: string; seconds?: number | undefined; narrow?: boolean }) {
  const locale = useLocale();
  const f = useCreatorFormat(locale);
  return (
    <span dir="ltr" className={cn("inline-flex items-center gap-1 rounded-full bg-creator-glass px-2 py-0.5 text-caption text-creator-fg backdrop-blur-glass", narrow && !seconds && "@work:hidden")}>
      <bdi className={cn("font-semibold", narrow && "@work:hidden")}>{source}</bdi>
      {seconds ? (
        <>
          <span className={narrow ? "@work:hidden" : undefined}>·</span>
          <span className="tabular-nums">{f.duration(seconds)}</span>
        </>
      ) : null}
    </span>
  );
}

/** What a small card shows at its foot: the source chip on a card that plays here, else the duration. */
function SmallCardChip({ video, narrow = false }: { video: BlockOf<"video">; narrow?: boolean }) {
  if (playsHere(video)) return <SourceChip source={providerName(video)} seconds={video.duration} narrow={narrow} />;
  return video.duration ? <Duration seconds={video.duration} /> : null;
}

export function VideoFeature({ video }: { video: BlockOf<"video"> | undefined }) {
  if (!video) return null;
  return (
    <figure className="grid min-w-0 grid-cols-1 gap-3">
      <ClickToLoad
        provider={providerName(video)}
        url={video.url}
        playback={video.playback}
        title={video.title}
        className="aspect-video rounded-creator-card"
        poster={<MediaImage src={video.poster.src} focal={video.poster.focal} alt="" sizes={mediaSizes.column} />}
      >
        {video.duration ? <Duration seconds={video.duration} /> : null}
      </ClickToLoad>
      <figcaption dir="auto" className={cn(pageSide, "text-body-lg leading-snug font-semibold")}>{ltrIslands(video.title)}</figcaption>
    </figure>
  );
}

/**
 * Two or more videos: a swipeable shelf. Titles sit under the frames (thumbnails often carry their
 * own lettering), with the duration on the frame — like a streaming app's row.
 */
export function VideoRail({ videos, desk = false }: { videos: BlockOf<"video">[]; /** A canvas page (ADR 0093): a feature or a grid from layout.work. */ desk?: boolean | undefined }) {
  const t = useTranslations("creator");
  if (desk) return <VideoDesk videos={videos} />;
  return (
    <div role="region" aria-label={t("scroller", { title: t("videos") })} tabIndex={0} className={railFrame}>
      <ul className={cn("flex gap-3", railTrack)}>
        {videos.map((video) => (
          <li key={video.id} data-block={video.id} className="grid w-4/5 shrink-0 snap-start content-start gap-3 @prose:w-3/4">
            <ClickToLoad
              compact
              marked={playsHere(video)}
              provider={providerName(video)}
              url={video.url}
              playback={video.playback}
              title={video.title}
              className="aspect-video rounded-creator-card"
              poster={<MediaImage src={video.poster.src} focal={video.poster.focal} alt="" sizes={mediaSizes.column} />}
            >
              {playsHere(video) || video.duration ? (
                <span aria-hidden className="absolute end-2 bottom-2">
                  <SmallCardChip video={video} />
                </span>
              ) : null}
            </ClickToLoad>
            <p dir="auto" className={cn(pageSide, "line-clamp-2 text-body leading-snug font-semibold")}>{video.title}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Videos on a canvas page (ADR 0093). Below layout.work the same shelf as everywhere; from there a mouse
 * cannot swipe, so the run stands across the canvas (`videoDesk`): a highlighted first video as a
 * feature, its player in eight columns and its title beside it, the others in an even row under it; or
 * an even row; a run that fits no row keeps the shelf, with buttons. A grid that does not scroll is no
 * scroll region (ScrollRegion drops the role and the tab stop).
 */
function VideoDesk({ videos }: { videos: BlockOf<"video">[] }) {
  const t = useTranslations("creator");
  const plan = videoDesk(videos.length, videos[0]?.highlight === true);
  const label = t("scroller", { title: t("videos") });
  // Every card is the shelf's small card below layout.work. From there the lead is the full player card
  // (large play button, the whole question before loading; `lead` adds only @work classes), and the
  // row's tiles stay small, a row of four with the question set tight, and give their titles a third line.
  const item = (video: BlockOf<"video">, lead: boolean, sizes: string, tight: boolean) => (
    <>
      <ClickToLoad
        compact
        marked={playsHere(video)}
        {...(lead ? { lead } : {})}
        {...(tight ? { tight } : {})}
        provider={providerName(video)}
        url={video.url}
        playback={video.playback}
        title={video.title}
        className={cn("aspect-video rounded-creator-card", lead && "@work:col-span-8")}
        poster={<MediaImage src={video.poster.src} focal={video.poster.focal} alt="" sizes={sizes} />}
      >
        {playsHere(video) || video.duration ? (
          lead ? (
            <SmallCardChip video={video} narrow />
          ) : (
            <span aria-hidden className="absolute end-2 bottom-2">
              <SmallCardChip video={video} />
            </span>
          )
        ) : null}
      </ClickToLoad>
      <p
        dir="auto"
        className={cn(pageSide, "line-clamp-2 text-body leading-snug font-semibold", lead ? "@work:col-span-4 @work:line-clamp-4 @work:pb-1 @work:text-h3" : "@work:line-clamp-3")}
      >
        {video.title}
      </p>
    </>
  );
  if (plan.kind === "rail") {
    return (
      <div data-rail-group className="grid min-w-0 gap-3">
        <div role="region" aria-label={label} tabIndex={0} className={railFrame}>
          <ul data-rail-track className={cn("flex gap-3", railTrack)}>
            {videos.map((video) => (
              <li key={video.id} data-block={video.id} className="grid w-4/5 shrink-0 snap-start content-start gap-3 @prose:w-3/4 @work:w-[calc((100%-3*var(--spacing-3))/3.25)]">
                {item(video, false, deskRow(3, "6", mediaSizes.column), false)}
              </li>
            ))}
          </ul>
        </div>
        <RailButtons from="work" />
      </div>
    );
  }
  const feature = plan.kind === "feature";
  return (
    <ScrollRegion label={label} className={cn(railFrame, "@work:overflow-visible")}>
      <ul data-scroll-track className={cn("flex gap-3", railTrack, "@work:grid @work:gap-x-6 @work:gap-y-8 @work:overflow-visible @work:pb-0", DESK_COLUMNS[plan.columns])}>
        {videos.map((video, index) => {
          const lead = feature && index === 0;
          return (
            <li
              key={video.id}
              data-block={video.id}
              className={cn("grid w-4/5 shrink-0 snap-start content-start gap-3 @prose:w-3/4 @work:w-auto", lead && "@work:col-span-full @work:grid-cols-12 @work:items-end @work:gap-x-6")}
            >
              {item(video, lead, lead ? deskSizes.leadVideo : deskRow(plan.columns, "6", mediaSizes.column), !lead && plan.columns === 4)}
            </li>
          );
        })}
      </ul>
    </ScrollRegion>
  );
}

/** Vertical clips: poster, platform mark, view count, title underneath. */
export function ShortsRail({
  block,
  desk = false,
  apart = false,
  showClipLinks = true,
}: {
  block: BlockOf<"shorts">;
  showClipLinks?: boolean;
  /** A canvas page (ADR 0093): six to a row from layout.work, a longer row with buttons. */
  desk?: boolean | undefined;
  /** On a canvas page, the row's section shows no products: three own clips share the canvas in thirds. */
  apart?: boolean | undefined;
}) {
  const t = useTranslations("creator");
  const locale = useLocale();
  const f = useCreatorFormat(locale);
  // An untitled rail (one that sits under its section's title, beside long videos) is named for what it holds: the
  // creator's own clips when every one is (ADR 0094), else shorts.
  const own = block.items.every((item) => item.motion);
  const label = t("scroller", { title: block.title?.trim() ? block.title : t(own ? "clips" : "shorts") });
  // A canvas page: up to four own clips stand on the products' four columns (their gap too), not a sixth each with
  // half the row left empty. Where their section shows no products to align with (`apart`), three share the canvas
  // in thirds, so the row's last column does not stand empty (Chili Massage's prices).
  const columns = desk && own && block.items.length <= 4;
  const thirds = columns && apart && block.items.length === 3;
  // A canvas page (ADR 0093): six stand whole across the canvas, so up to six the row is a scroll region
  // only while it scrolls (ScrollRegion: below layout.work, as on every page), and from there no screen
  // reader hears of a scrollable row. A longer row shows six and a half, so the cut card says there is
  // more; every short is a button, so it needs no stop of its own (Tab walks the cards and brings each
  // whole into view; the buttons page it), and the list keeps the row's name. From layout.prose, where the
  // row stands in the column and no longer has the phone's gutter beside it, the scrolling list clips what passes
  // its edge, so it keeps 4 px for its cards' focus rings: above them, before the first and after the last (the last
  // card's margin, which the scroll reaches). Its end stays on the column's edge, so the card the row cuts ends where
  // the column's words end, not 4 px past them. On the canvas from layout.work, where the cards stand whole, the list
  // keeps the 4 px at both ends instead (a margin after the last would make a full row scroll by 4 px).
  const pages = block.items.length > SHORTS_ROW;
  const scrolls = desk && !pages;
  const track = (
    <ul
      {...(desk ? (pages ? { "data-rail-track": "", "aria-label": label } : { "data-scroll-track": "" }) : {})}
      className={cn("flex gap-3", railTrack, "@prose:-ms-1 @prose:-mt-1 @prose:scroll-px-1 @prose:ps-1 @prose:pt-1", desk && "@work:-me-1 @work:pe-1", desk && columns && "@work:gap-6")}
    >
      {block.items.map((item, index) => (
        // Two fifths of the row at every phone width, so the next card always shows (about half of it at 360 to
        // 430 px; audit item 12): a row that looks whole hides that it goes on. Keyed by place too: a creator's own
        // clips may all lead to the same address (each to one booking page, say).
        <li
          key={`${String(index)}:${item.url}`}
          className={cn(
            "grid w-2/5 shrink-0 snap-start content-start gap-2 @prose:last:me-1",
            desk && "@work:last:me-0",
            desk &&
              (columns
                ? thirds
                  ? // A third of the canvas, but never taller than the window less its bar and air for the link
                    // (spacing-32), so a clip and its link stand in one view on a short laptop window.
                    "@work:w-[calc((100%-2*var(--spacing-6))/3)] @work:max-w-[calc((100svh-var(--spacing-32))*var(--aspect-short))]"
                  : "@work:w-[calc((100%-3*var(--spacing-6))/4)]"
                : pages
                  ? "@work:w-[calc((100%-6*var(--spacing-3))/6.5)]"
                  : "@work:w-[calc((100%-5*var(--spacing-3))/6)]"),
          )}
        >
          {item.motion ? (
            // The creator's own clip (ADR 0094): its first frame, the clip looping over it once it is in view (still
            // for reduced motion and data saver, a button that pauses it, named for its place in the row and
            // described by the still), and its words, a link to where the creator says (the product it shows, when the
            // footage is theirs; never a product or treatment for stock footage). The link's words show whole at
            // every width and under text spacing (WCAG 1.4.10, 1.4.12): a link cut to "Massage…" no longer says
            // where it leads. It loads nothing from elsewhere, so the privacy notice does not speak of it.
            <>
              <span data-own-clip className="relative block aspect-short overflow-hidden rounded-creator-card bg-creator-surface-2">
                <MediaImage
                  id={`${block.id}-clip-${String(index + 1)}`}
                  src={item.poster.src}
                  focal={item.poster.focal}
                  alt={item.poster.alt}
                  sizes={columns ? deskRow(thirds ? 3 : 4, "6", mediaSizes.short) : desk ? deskRow(SHORTS_ROW, "3", mediaSizes.short) : mediaSizes.short}
                />
                <ClipMotion
                  src={item.motion.src}
                  names={{ play: t("clipPlay", { position: String(index + 1) }), pause: t("clipPause", { position: String(index + 1) }) }}
                  describedBy={`${block.id}-clip-${String(index + 1)}`}
                />
              </span>
              {showClipLinks ? (
                <a
                  href={item.url}
                  dir="auto"
                  className={cn(
                    pageSide,
                    "rounded-xs text-small leading-snug font-semibold text-creator-accent-text transition-colors duration-micro hover:text-creator-fg focus-visible:focus-ring motion-reduce:transition-none",
                  )}
                >
                  {ltrIslands(item.title)} <Icon icon={icons.external} size="sm" className="inline rtl:-scale-x-100" />
                </a>
              ) : null}
            </>
          ) : (
            <>
              <ClickToLoad
                compact
                marked
                provider={providerOf(item.url) ?? "YouTube"}
                url={item.url}
                title={item.title}
                className="aspect-short rounded-creator-card"
                poster={<MediaImage src={item.poster.src} focal={item.poster.focal} alt="" sizes={desk ? deskRow(SHORTS_ROW, "3", mediaSizes.short) : mediaSizes.short} />}
              >
                <span aria-hidden className="absolute end-2 top-2 grid size-control-sm place-items-center rounded-full bg-creator-glass text-creator-fg backdrop-blur-glass">
                  <PlatformIcon icon={siYoutubeshorts} size="sm" />
                </span>
                {/* A count where the creator gave one, nothing where none (audit item 9). A screen reader hears it once,
                    as words ("80K views"), not the figure and then the words. */}
                {item.views ? (
                  <span className="absolute start-2 bottom-2 inline-flex items-center gap-1 rounded-full bg-creator-glass px-2 py-0.5 text-caption font-medium whitespace-nowrap text-creator-fg backdrop-blur-glass">
                    <Icon icon={icons.preview} size="sm" />
                    <span aria-hidden>{f.compact(item.views)}</span>
                    <span className="sr-only">{t("views", { count: f.compact(item.views) })}</span>
                  </span>
                ) : null}
              </ClickToLoad>
              <p dir="auto" className={cn(pageSide, "line-clamp-2 text-small leading-snug font-medium", desk && "@work:line-clamp-3")}>{ltrIslands(item.title)}</p>
            </>
          )}
        </li>
      ))}
    </ul>
  );
  const rail = scrolls ? (
    <ScrollRegion label={label} className={railFrame}>
      {track}
    </ScrollRegion>
  ) : (
    <div {...(desk ? {} : { role: "region", "aria-label": label, tabIndex: 0 })} className={railFrame}>
      {track}
    </div>
  );
  if (!desk) return rail;
  return (
    <div data-rail-group className="grid min-w-0 gap-3">
      {rail}
      {/* Six fit the canvas: only a longer row needs back and forward. */}
      {pages ? <RailButtons from="work" /> : null}
    </div>
  );
}

export function ProductGrid({
  products,
  surface,
  desk = false,
}: {
  products: BlockOf<"product">[];
  surface: string;
  /** A canvas page (ADR 0093): from layout.work one row across the canvas (`productColumns`); the picture leans in under the pointer. */
  desk?: boolean | undefined;
}) {
  const locale = useLocale();
  const f = useCreatorFormat(locale);
  const columns = productColumns(products.length);
  return (
    <ul className={desk ? cn("grid grid-cols-2 gap-3 @work:gap-6", DESK_COLUMNS[columns]) : "grid grid-cols-2 gap-3"}>
      {products.map((product) => (
        <li key={product.id} data-block={product.id} className="min-w-0">
          <a href={product.url} className={cn("grid h-full content-start overflow-hidden rounded-creator-card", surface, pressable, desk && "group")}>
            <span className={desk ? "relative aspect-square @work:overflow-hidden" : "relative aspect-square"}>
              <MediaImage src={product.image.src} focal={product.image.focal} alt={product.image.alt} sizes={desk ? deskRow(columns, "6", mediaSizes.half) : mediaSizes.half} {...(desk ? { className: deskZoom } : {})} />
            </span>
            <span className="grid gap-1 p-3 @preview:p-4">
              <span dir="auto" className={cn(pageSide, "line-clamp-2 text-body leading-snug font-semibold")}>{product.title}</span>
              <span className="flex flex-wrap items-center gap-2 text-small text-creator-fg-muted">
                {/* Prices read left to right in every language ("39 US$", not "$US 39" on Arabic pages). */}
                <bdi dir="ltr">{f.price(product.price, product.currency)}</bdi>
                {product.affiliate ? <AdLabel /> : null}
              </span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export function ProductRow({ product, surface }: { product: BlockOf<"product"> | undefined; surface: string }) {
  const t = useTranslations("creator");
  const locale = useLocale();
  const f = useCreatorFormat(locale);
  if (!product) return null;
  return (
    <MediaRow
      href={product.url}
      image={product.image}
      title={product.title}
      subtitle={<bdi dir="ltr">{f.price(product.price, product.currency)}</bdi>}
      surface={surface}
      ad={product.affiliate}
      trailing={
        <span className="inline-flex h-control-sm items-center rounded-creator-button bg-creator-accent px-4 text-small font-semibold text-creator-accent-fg">{t("buy")}</span>
      }
    />
  );
}

/** Partners, sponsors, teams: logo tiles. Two columns carry the role, three show the name only. */
export function BrandGrid({ block, desk = false }: { block: BlockOf<"brands">; /** A canvas page (ADR 0093): from layout.work one row across the canvas (`brandColumns`). */ desk?: boolean | undefined }) {
  const wide = block.columns === 2;
  const columns = brandColumns(block);
  return (
    <ul className={cn("grid gap-3", wide ? "grid-cols-2" : "grid-cols-3", desk && "@work:gap-6", desk && DESK_COLUMNS[columns])}>
      {block.items.map((item) => {
        const body = (
          <>
            <span className="relative block aspect-square overflow-hidden rounded-creator-card">
              {/* A client without a logo among clients with one: its initials on a fill step, never a "missing picture" sign
                  (a public page drops logos kept on other hosts). A block without any logo is a list of names instead. */}
              {hasImage(item.logo) ? (
                <MediaImage src={item.logo.src} alt="" sizes={desk ? deskRow(columns, "6", wide ? mediaSizes.half : mediaSizes.third) : wide ? mediaSizes.half : mediaSizes.third} />
              ) : (
                <Monogram name={item.name} className="bg-creator-surface-2 text-h2 text-creator-fg-muted" />
              )}
            </span>
            <span className={cn("grid gap-0.5", wide ? "px-1 pt-2" : "px-0.5 pt-2")}>
              <span dir="auto" className={cn(pageSide, "line-clamp-2 leading-snug font-semibold", wide ? "text-body" : "text-small")}>{item.name}</span>
              {wide && item.role ? <span dir="auto" className={cn(pageSide, "truncate text-small text-creator-fg-muted")}>{ltrIslands(item.role)}</span> : null}
            </span>
          </>
        );
        return (
          <li key={item.name} className="min-w-0">
            {item.url ? (
              <a href={item.url} className="block rounded-creator-card transition-[scale] duration-standard ease-standard focus-visible:focus-ring active:scale-pressed motion-reduce:active:scale-none">
                {body}
              </a>
            ) : (
              <div>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** A plain link: the label leads, its destination sits underneath so visitors know where they go. */
/**
 * A link button: an icon that says where it goes (chosen, or read from the address), the title, and a
 * second line (the creator's subtitle, else the address so visitors know before they tap). The
 * highlighted link is the page's primary action, filled with the accent (on filled pages the other
 * links turn soft, see PosterRenderer), so one button always leads. A link with a code has it under the
 * button, as its own chip and copy button outside the link (`LinkCode`, ADR 0094).
 */
export function TextLink({ block, style }: { block: BlockOf<"link">; style: CreatorButtonStyle }) {
  const primary = block.highlight;
  const onColor = primary || style === "filled";
  const glyph = linkGlyph(block.url, block.icon);
  const tone = primary ? "bg-creator-accent text-creator-accent-fg" : linkStyleClasses[style];
  const link = (
    <a
      href={block.url}
      className={cn(
        "flex min-h-creator-button items-center gap-3 rounded-creator-button py-3 ps-3 pe-4",
        tone,
        !primary && style === "minimal" && "ps-0 pe-1",
        pressable,
        cardHover,
        !primary && style === "minimal" && "before:hidden after:hidden",
      )}
    >
      {/* Icon tile, tinted from the button's own color so it works on every theme. */}
      <span className={cn("relative grid size-10 shrink-0 place-items-center rounded-creator-button", !onColor && "text-creator-accent-text")}>
        <span aria-hidden className="absolute inset-0 rounded-[inherit] bg-current opacity-pressed" />
        <LinkGlyph glyph={glyph} size="md" />
      </span>
      {/* In Arabic the title's taller line (leading-normal, for the dots below its last line) already holds the 2 px
          the gap adds in Latin, so the gap goes: the two lines stand as far apart as in Latin, and an Arabic Shop under
          a capped hero photo still ends in a 360 × 640 first view (ADR 0094, audit item 1). */}
      <span className="grid min-w-0 flex-1 gap-0.5 text-start rtl:gap-0">
        {/* Two lines before an ellipsis: headlines and long titles stay readable, in lines of even length. */}
        <span dir="auto" className={cn(pageSide, "line-clamp-2 text-body-lg leading-snug font-semibold text-balance rtl:leading-normal")}>{block.title}</span>
        <span className={cn("flex min-w-0 items-center gap-2 text-small", !onColor && "text-creator-fg-muted")}>
          {/* The creator's own line takes two lines before an ellipsis, so its last words (a code, a price)
              are not cut on a phone (ADR 0094); the address Linkyo writes in its place keeps to one. */}
          <span dir="auto" className={cn(pageSide, block.subtitle === undefined ? "truncate" : "line-clamp-2")}>
            {/* Hosts, emails and phone numbers read left to right, also on Arabic pages (+49 …), and so do
                the handles and addresses in the creator's own line (ltrIslands). */}
            {block.subtitle === undefined ? <bdi dir="ltr">{linkDestination(block.url)}</bdi> : ltrIslands(block.subtitle)}
          </span>
          {block.affiliate ? <AdLabel /> : null}
        </span>
      </span>
      {block.badge ? (
        <span dir="auto" className={cn(pageSide, "shrink-0 rounded-full px-2 py-0.5 text-caption font-semibold", onColor ? "bg-creator-bg text-creator-fg" : "bg-creator-accent text-creator-accent-fg")}>
          {block.badge}
        </span>
      ) : null}
      <Icon icon={icons.external} size="sm" className="shrink-0" />
    </a>
  );
  if (block.code === undefined) return link;
  return (
    <div className="grid min-w-0 gap-2">
      {link}
      <LinkCode code={block.code} />
    </div>
  );
}

/**
 * Live now: one compact, inverted row — who, where and a pulsing LIVE badge. The whole row opens the
 * live; a planned or past live is a calm row instead (see LiveNextRow).
 */
export function LiveRow({ block, surface }: { block: BlockOf<"live">; surface: string }) {
  const t = useTranslations("creator");
  const locale = useLocale();
  const f = useCreatorFormat(locale);
  if (!block.isLive) return <LiveNextRow block={block} surface={surface} />;
  const platform = platformName(block.platform);
  return (
    <a
      id={block.id}
      href={block.url}
      className={cn("relative flex scroll-mt-20 items-center gap-4 overflow-hidden rounded-creator-card bg-creator-accent p-3 pe-4 text-creator-accent-fg", pressable)}
    >
      <span className="grid size-16 shrink-0 place-items-center rounded-md bg-creator-accent-fg text-creator-accent">
        <PlatformGlyph platform={block.platform} size="lg" />
      </span>
      <span className="grid min-w-0 flex-1 gap-1">
        <span className="truncate text-body font-semibold">
          <bdi dir="ltr">@{block.channel}</bdi>
        </span>
        <span className="truncate text-small">{block.viewers ? `${platform} · ${t("watching", { count: f.compact(block.viewers) })}` : platform}</span>
      </span>
      <span className="inline-flex h-control-sm shrink-0 items-center gap-2 rounded-full bg-danger-fill px-3 text-caption font-bold tracking-wide text-danger-fill-fg uppercase">
        <span aria-hidden className="size-dot rounded-full bg-current poster-pulse" />
        {t("liveNow")}
      </span>
    </a>
  );
}

const bdi = (chunks: ReactNode) => <bdi>{chunks}</bdi>;

/**
 * The highlighted card: its picture, then its words (a title set in the display face, in lines of even length).
 * A card that sells a product on the page (`product`, from `cardSales`; ADR 0094, audit item 8) shows it like the
 * products under it: its picture square, from layout.work on half the canvas (six of twelve columns with their gaps,
 * the products' own lines); and its words end in the way to it, "Shop the {title} · {price}" in the product's own
 * title and price, set as a link is (the body colour, bold, the arrow; the card itself is the link). That line names
 * the product's block, so the dashboard finds the product in the card.
 */
export function FeaturedCard({
  block,
  surface,
  desk = false,
  product,
}: {
  block: BlockOf<"card">;
  surface: string;
  /** A canvas page (ADR 0093): from layout.work the picture in seven columns, the words beside it; the picture leans in under the pointer. */
  desk?: boolean | undefined;
  /** The product the card sells: a product on the page at the card's address. */
  product?: BlockOf<"product"> | undefined;
}) {
  const t = useTranslations("creator");
  const locale = useLocale();
  const f = useCreatorFormat(locale);
  return (
    <a
      href={block.url}
      className={cn(
        "grid overflow-hidden rounded-creator-card",
        surface,
        pressable,
        desk && "group @work:grid-cols-12 @work:items-center",
        product && (desk ? "@work:gap-x-6" : "group"),
      )}
    >
      <span
        className={
          product
            ? desk
              ? "relative aspect-square @work:col-span-6 @work:overflow-hidden"
              : "relative aspect-square"
            : desk
              ? "relative aspect-video @work:col-span-7 @work:overflow-hidden"
              : "relative aspect-video"
        }
      >
        <MediaImage
          src={block.image.src}
          focal={block.image.focal}
          alt={block.image.alt}
          sizes={desk ? (product ? deskSizes.productCard : deskSizes.card) : mediaSizes.column}
          {...(desk ? { className: deskZoom } : {})}
        />
      </span>
      <span className={cn("grid gap-1 p-4 @prose:p-5", desk && (product ? "@work:col-span-6 @work:gap-3 @work:p-10" : "@work:col-span-5 @work:gap-3 @work:p-10"))}>
        <span dir="auto" className={cn(pageSide, "font-creator-display text-h3 leading-tight text-balance", desk && "@work:text-h2")} style={displayStyle}>
          {block.title}
        </span>
        {block.description ? <span dir="auto" className={cn(pageSide, "text-body text-creator-fg-muted", desk && "@work:text-body-lg")}>{ltrIslands(block.description)}</span> : null}
        {/* The card carries the product's price now, so the product's own label as advertising too. */}
        {block.affiliate || product?.affiliate ? <AdLabel className="justify-self-start text-creator-fg-muted" /> : null}
        {product ? (
          <span
            data-block={product.id}
            className="justify-self-start pt-2 text-body font-semibold text-creator-accent-text transition-colors duration-micro group-hover:text-creator-fg motion-reduce:transition-none"
          >
            {t.rich("shopProduct", { title: product.title, bdi })} ·{" "}
            {/* The price reads left to right in every language, and the arrow never leaves it for a line of its own. */}
            <span className="whitespace-nowrap">
              <bdi dir="ltr">{f.price(product.price, product.currency)}</bdi> <Icon icon={icons.external} size="sm" className="inline" />
            </span>
          </span>
        ) : null}
      </span>
    </a>
  );
}

/**
 * A sign-up block (ADR 0122). With `fans` (a creator page whose fan list is on, `/u/<username>`) its form takes real
 * sign-ups; everywhere else it is a sample that sends nothing.
 */
export function NewsletterCard({
  block,
  surface,
  heading: Heading,
  locale,
  back,
  fans,
}: {
  block: BlockOf<"newsletter">;
  surface: string;
  heading: HeadingTag;
  locale?: string | undefined;
  /** The page's own path (the way back from the answer's page). */
  back?: string | undefined;
  fans?: FanPage | null | undefined;
}) {
  return (
    <section aria-label={block.title} className={cn("grid gap-5 rounded-creator-card p-5 @prose:p-6", surface)}>
      <div className="flex items-start gap-4">
        <span aria-hidden className="grid size-control-lg shrink-0 place-items-center rounded-full bg-creator-accent text-creator-accent-fg">
          <Icon icon={icons.email} size="md" />
        </span>
        <div className="grid min-w-0 gap-1">
          <Heading dir="auto" className={cn(pageSide, "font-creator-display text-h3 leading-tight")} style={displayStyle}>
            {block.title}
          </Heading>
          {block.description ? <p dir="auto" className={cn(pageSide, "text-small text-creator-fg-muted")}>{ltrIslands(block.description)}</p> : null}
        </div>
      </div>
      <NewsletterForm label={block.button} locale={locale} back={back} fan={fans ? { ...fans, block: block.id } : null} />
    </section>
  );
}

/**
 * A gallery on a canvas page (ADR 0093). Below layout.work the phone's sideways rail; from there a
 * mouse cannot swipe, so pictures that fit stand in a grid across the canvas (`galleryDesk`): five or
 * nine as a bento with the first across two columns and two rows. A grid that does not scroll is no
 * scroll region. Counts that fit no grid keep the rail, with buttons.
 */
export function DeskGallery({ block, label }: { block: BlockOf<"gallery">; label: string }) {
  const plan = galleryDesk(block.images.length);
  const frame = cn(railFrame, "snap-x scroll-px-creator-gutter overflow-x-auto @prose:scroll-px-0");
  if (plan.kind === "rail") {
    return (
      <div data-rail-group className="grid min-w-0 gap-3">
        <div role="region" aria-label={label} tabIndex={0} data-rail-track className={frame}>
          <ul className="flex gap-3 px-creator-gutter @prose:px-0">
            {block.images.map((image, index) => (
              <li
                key={`${String(index)}:${image.src}`}
                className="relative aspect-portrait w-4/5 shrink-0 snap-start overflow-hidden rounded-creator-card @prose:w-3/5 @work:w-[calc((100%-3*var(--spacing-3))/4.25)]"
              >
                <MediaImage src={image.src} focal={image.focal} alt={image.alt} sizes={deskRow(4, "3", mediaSizes.gallery)} />
              </li>
            ))}
          </ul>
        </div>
        {block.images.length > 4 ? <RailButtons from="work" /> : null}
      </div>
    );
  }
  return (
    <ScrollRegion label={label} className={cn(frame, "@work:overflow-visible")}>
      <ul className={cn("flex gap-3 px-creator-gutter @prose:px-0 @work:grid @work:gap-2", DESK_COLUMNS[plan.columns])}>
        {block.images.map((image, index) => {
          const lead = plan.lead && index === 0;
          return (
            <li
              key={`${String(index)}:${image.src}`}
              className={cn("relative aspect-portrait w-4/5 shrink-0 snap-start overflow-hidden rounded-creator-card @prose:w-3/5 @work:w-auto", lead && "@work:col-span-2 @work:row-span-2 @work:aspect-auto")}
            >
              <MediaImage src={image.src} focal={image.focal} alt={image.alt} sizes={lead ? deskSizes.bentoLead : plan.lead ? deskSizes.bentoTile : deskRow(plan.columns, "2", mediaSizes.gallery)} />
            </li>
          );
        })}
      </ul>
    </ScrollRegion>
  );
}
