import type { BookingRow, BookingView, BookingWeek } from "@linkyo/blocks/booking";
import { cn, Icon, icons } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import type { CSSProperties, ReactNode } from "react";

import { blockLang, daysText, durationChip, durationsLine, placesText, rangesParts, rangeText, rowPriceText, type BlockWords } from "@/features/bookings/block-text";
import { zoneLongName } from "@/features/bookings/format";

/**
 * The booking block's parts (ADR 0110 §7), drawn on the server by every direction: a service as a row in the anatomy
 * of a date row (`poster/events.tsx`), and the week a block with `hours: true` lists. Each direction gives its own
 * surfaces; the words, their order and their directions are the same everywhere. Nothing here reads the clock: what
 * is drawn depends on the offer and the hours only, so a cached page never shows anything live. The one live line, whether
 * the studio is open right now (`OpeningLine`), is written by the page's own script in the visitor's browser.
 */

/** Any instant gives the generic zone name ("Mitteleuropäische Zeit"); a fixed one keeps the HTML the same all year. */
const ZONE_AT = new Date(Date.UTC(2024, 0, 1, 12));

function useBlockWords(): { lang: ReturnType<typeof blockLang>; t: ReturnType<typeof useTranslations<"booking.block">>; words: BlockWords } {
  const t = useTranslations("booking.block");
  const lang = blockLang(useLocale());
  const words: BlockWords = (key, values) => (key === "from" ? t("from", { price: values?.price ?? "" }) : t(key));
  return { lang, t, words };
}

/**
 * One service: the shortest duration in a chip where a date row has its date, the title (two lines at most), every
 * duration on its own line (never cut), the price and the kinds of place, and the accent circle "Termin wählen". The
 * whole row is one link to step 1 or 2 of the flow. The chip repeats the durations line, so it is hidden from
 * assistive technology; the row reads "Haarschnitt, 30 oder 60 Min., ab 39 € · Studio, Termin wählen".
 */
export function BookingRowLink({
  row,
  className,
  chipClassName,
  displayStyle,
  textSide,
}: {
  row: BookingRow;
  /** The row's surface, shape and pressed look (the direction's). */
  className: string;
  /** The chip's fill and shape (the direction's). */
  chipClassName: string;
  /** The display face's style for the chip's number. */
  displayStyle?: CSSProperties | undefined;
  /** Text alignment that follows the page, not the words (Poster's `pageSide`). */
  textSide?: string | undefined;
}) {
  const { lang, t, words } = useBlockWords();
  const shortest = row.minutes[0] ?? 0;
  const chip = durationChip(lang, shortest);
  return (
    <a href={row.href} className={cn("flex items-center gap-4", className)}>
      <span aria-hidden className={cn("grid h-16 min-w-16 shrink-0 content-center justify-items-center gap-1 px-1 leading-none", chipClassName)}>
        <span className="font-creator-display text-h2 leading-none tabular-nums" style={displayStyle}>
          {chip.value}
        </span>
        <span className="text-caption font-semibold text-creator-fg-muted">{chip.unit}</span>
      </span>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span dir="auto" className={cn(textSide, "line-clamp-2 text-body-lg leading-snug font-semibold break-words")}>
          {row.title}
        </span>
        <span className={cn(textSide, "text-small text-creator-fg-muted")}>{durationsLine(lang, row.minutes)}</span>
        <span className={cn(textSide, "text-small text-creator-fg-muted")}>
          {rowPriceText(lang, row, words)}
          {row.places.length > 0 ? ` · ${placesText(lang, row.places, words)}` : null}
        </span>
      </span>
      <span className="grid size-control-md shrink-0 place-items-center rounded-full bg-creator-accent text-creator-accent-fg">
        <Icon icon={icons.booking} size="sm" label={t("choose")} />
      </span>
    </a>
  );
}

/**
 * The week, as a list of days and their ranges ("Mo–Fr 9–13 und 14–20"), under its heading and over the zone line
 * ("Zeiten in Mitteleuropäische Zeit"). Every range reads left to right, start before end, in Arabic too.
 */
export function BookingWeekList({
  week,
  heading: Heading,
  className,
  headingClassName,
  headingStyle,
}: {
  week: BookingWeek;
  heading: "h2" | "h3";
  className?: string | undefined;
  headingClassName?: string | undefined;
  headingStyle?: CSSProperties | undefined;
}) {
  const { lang, t } = useBlockWords();
  const zone = zoneLongName(lang, week.zone, ZONE_AT);
  return (
    <div className={cn("grid gap-3", className)}>
      <Heading className={cn("text-body-lg font-semibold", headingClassName)} style={headingStyle}>
        {t("hours")}
      </Heading>
      {week.opening ? <OpeningLine /> : null}
      <dl className="grid gap-1 text-body">
        {week.groups.map((group) => (
          <div key={group.from} className="flex flex-wrap items-baseline justify-between gap-x-4">
            <dt className="font-semibold">{daysText(lang, group)}</dt>
            <dd className="text-end tabular-nums">{ranges(lang, group.ranges)}</dd>
          </div>
        ))}
      </dl>
      <p className="text-small text-creator-fg-muted">{t("hoursZone", { zone })}</p>
    </div>
  );
}

/**
 * Whether the studio is open right now: resting words that are always true; the page's own script writes the state
 * (features/bookings/opening.ts). A component of its own, so only a page that draws the line reads its words. The words
 * carry the state, the dot only repeats it; at a larger letter size they wrap and the dot stays at the first line.
 */
function OpeningLine() {
  const t = useTranslations("creator.opening");
  return (
    <p data-opening="" suppressHydrationWarning className="group/opening -mt-2 flex min-w-0 items-start gap-2 text-small font-medium">
      <span aria-hidden className="flex h-lh shrink-0 items-center">
        <span className="size-dot rounded-full bg-creator-fg-muted group-data-open/opening:bg-success" />
      </span>
      {/* The script writes into the last child. */}
      <span suppressHydrationWarning className="min-w-0">
        {t("label")}
      </span>
    </p>
  );
}

function ranges(lang: ReturnType<typeof blockLang>, list: readonly [number, number][]): ReactNode {
  return rangesParts(lang, list.length).map((part, index) =>
    part.kind === "range" ? (
      <bdi key={index} dir="ltr">
        {rangeText(list[part.index] ?? [0, 0])}
      </bdi>
    ) : (
      part.value
    ),
  );
}

/** The block's rows as a list, each row a `BookingRowLink` with the direction's surfaces. */
export function BookingRowList({
  rows,
  listClassName,
  ...row
}: Omit<Parameters<typeof BookingRowLink>[0], "row"> & { rows: readonly BookingRow[]; listClassName?: string | undefined }) {
  return (
    <ul className={cn("grid gap-2", listClassName)}>
      {rows.map((item) => (
        <li key={item.id} className="min-w-0">
          <BookingRowLink row={item} {...row} />
        </li>
      ))}
    </ul>
  );
}

/**
 * The booking block in Gallery, Stage and Mosaic (ADR 0110 §7: their generic row fallback): the same rows, week and
 * foot action as Poster's, on the direction's own card surface. The caller draws the block's title its own way.
 */
export function GenericBooking({
  view,
  card,
  heading,
  displayStyle,
}: {
  view: BookingView;
  /** The direction's card: border, fill and corners. */
  card: string;
  heading: "h2" | "h3";
  displayStyle?: CSSProperties | undefined;
}) {
  const t = useTranslations("booking.block");
  return (
    <div data-booking="" className="grid min-w-0 gap-3">
      {view.rows.length > 0 ? (
        <BookingRowList
          rows={view.rows}
          className={cn(card, "p-3 transition-colors duration-micro hover:border-creator-line-strong focus-visible:focus-ring")}
          chipClassName="rounded-md bg-creator-surface-2"
          displayStyle={displayStyle}
        />
      ) : null}
      {view.hours ? <BookingWeekList week={view.hours} heading={heading} className={cn(card, "p-4")} /> : null}
      {view.all ? (
        <a
          href={view.all}
          className="flex min-h-touch-target items-center justify-center gap-2 rounded-creator-button border border-creator-line-strong px-4 py-2 text-body font-semibold text-creator-fg transition-colors duration-micro hover:bg-creator-surface-2 focus-visible:focus-ring"
        >
          {t("all")}
          <Icon icon={icons.external} size="sm" className="shrink-0" />
        </a>
      ) : null}
    </div>
  );
}
