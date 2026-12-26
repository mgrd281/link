import { tokens } from "@linkyo/tokens";
import { Card, Icon, icons, SelectionSummary, Stepper } from "@linkyo/ui";
import { Fragment, type ReactNode } from "react";

import { MediaImage, Monogram } from "@/features/directions/shared/creator-kit";

import type { FlowLang } from "./flow";

/**
 * The flow's server-drawn parts (ADR 0110 §8, §18), in the creator's roles (`tone="creator"`): the header with the
 * creator and the language switch, the progress, the step-1 cards, step 2's compact rows, the month as a `<table>` of
 * links, the creator's contact ways, the § 17 notice and the foot. No dock, no privacy bar, no desktop QR panel here.
 */

export const LINK =
  "inline-flex min-h-touch-target items-center gap-1 text-small font-semibold text-creator-accent-text transition-colors duration-micro hover:text-creator-fg [--color-focus:var(--creator-fg)] focus-visible:focus-ring motion-reduce:transition-none";

/** A button with a frame of its own beside the filled ones: the island's quiet buttons (island/details.tsx) as a link. */
const OUTLINED =
  "inline-flex min-h-touch-target items-center gap-1 rounded-creator-button border border-creator-line-strong px-4 py-2 text-small font-semibold text-creator-fg transition-colors duration-micro hover:bg-creator-surface-2 [--color-focus:var(--creator-fg)] focus-visible:focus-ring motion-reduce:transition-none";

export const LANGS: readonly FlowLang[] = ["de", "en", "ar"];

export interface Switch {
  current: FlowLang;
  names: Record<FlowLang, string>;
  label: string;
  /** Each language's address: links, or on step 3 the same form posted to the other language's address. */
  hrefs: Record<FlowLang, string>;
  /** Step 3's form: the switch submits it (`intent=lang:<code>`), so every field is kept. `paid`: it orders something. */
  form: { id: string; paid: boolean } | null;
}

/** The language switch: the names from 640 px, a `<details>` below; never on the code screen or the success view. */
export function LanguageSwitch({ current, names, label, hrefs, form }: Switch) {
  const item = (lang: FlowLang, wide: boolean) => {
    const cls = `${LINK} px-1 ${lang === current ? "text-creator-fg" : ""} ${wide ? "" : "w-full"}`;
    if (lang === current) {
      return (
        <span lang={lang} aria-current="true" className={`${cls} cursor-default`}>
          {names[lang]}
        </span>
      );
    }
    return form ? (
      <button type="submit" form={form.id} formAction={hrefs[lang]} formMethod="post" formEncType="multipart/form-data" name="intent" value={`lang:${lang}`} lang={lang} className={cls}>
        {names[lang]}
      </button>
    ) : (
      <a href={hrefs[lang]} hrefLang={lang} lang={lang} className={cls}>
        {names[lang]}
      </a>
    );
  };
  return (
    <nav aria-label={label} data-booking-hide-after="" className="shrink-0">
      {form ? (
        <>
          {/* Enter in a field presses the first button of the form, which must not be a language: it sends a free
              appointment, and does nothing where something is ordered, which only the button that says so does. */}
          <button type="submit" form={form.id} disabled={form.paid} hidden />
          {/* The same step drawn anew once the offer changed (the island presses it). */}
          <button type="submit" form={form.id} formAction={hrefs[current]} formMethod="post" formEncType="multipart/form-data" name="intent" value="changed" hidden />
        </>
      ) : null}
      <ul className="hidden items-center sm:flex">
        {LANGS.map((lang, index) => (
          <li key={lang} className="flex items-center">
            {index > 0 ? (
              <span aria-hidden className="px-1 text-creator-fg-muted">
                ·
              </span>
            ) : null}
            {item(lang, true)}
          </li>
        ))}
      </ul>
      <details className="relative sm:hidden">
        {/* The name holds the code drawn ("DE"), so a voice command that says what it sees finds it (WCAG 2.5.3). */}
        <summary className={`${LINK} min-w-touch-target cursor-pointer list-none justify-center`} aria-label={`${label}: ${names[current]}${current === "ar" ? "، " : ", "}${current.toUpperCase()}`}>
          <span aria-hidden>{current.toUpperCase()}</span>
          <Icon icon={icons.expand} size="sm" />
        </summary>
        <ul className="absolute end-0 top-full layer-popover grid min-w-32 rounded-creator-card border border-creator-line bg-creator-bg p-1">
          {LANGS.map((lang) => (
            <li key={lang}>{item(lang, false)}</li>
          ))}
        </ul>
      </details>
    </nav>
  );
}

/** The header: the creator's picture and name (the way back to the page) and the language switch. */
export function FlowHeader({ name, avatar, home, language }: { name: string; avatar: { src: string; alt: string } | null; home: string; language: Switch }) {
  return (
    <header className="mx-auto flex w-full max-w-creator items-center justify-between gap-3 px-creator-gutter py-2 md:max-w-column-wide">
      <a href={home} className="flex min-h-touch-target min-w-0 items-center gap-3 rounded-creator-button [--color-focus:var(--creator-fg)] focus-visible:focus-ring">
        <span className="relative size-avatar-md shrink-0 overflow-hidden rounded-full">
          {avatar?.src ? <MediaImage src={avatar.src} alt="" sizes={`${tokens.size.avatarMd}px`} className="size-full object-cover" /> : <Monogram name={name} className="text-small" />}
        </span>
        <bdi className="min-w-0 truncate text-body font-semibold">{name}</bdi>
      </a>
      <LanguageSwitch {...language} />
    </header>
  );
}

export interface ProgressProps {
  label: string;
  steps: readonly [string, string, string];
  doneLabel: string;
  current: 0 | 1 | 2;
  /** The chosen service (and on step 3 its time) as summary lines, each with its way back. */
  lines: { label: string; value: ReactNode; action: { label: string; accessibleLabel: string; href: string } }[];
}

/** The progress: an `<ol>` of the three labels, and the choices so far as separate summary lines. */
export function Progress({ label, steps, doneLabel, current, lines }: ProgressProps) {
  return (
    <div className="grid gap-2" data-booking-hide-after="">
      {/* With letters at twice their size the three do not fit beside each other on a phone. */}
      <Stepper label={label} steps={steps} current={current} doneLabel={doneLabel} tone="creator" className="flex-wrap" />
      {lines.map((line) => (
        <SelectionSummary key={line.action.href} label={line.label} value={line.value} action={line.action} tone="creator" className="border-t border-creator-line pt-1" />
      ))}
    </div>
  );
}

export interface ServiceCard {
  id: string;
  title: string;
  description: string | null;
  /** The places, the durations and the price: each isolated (`bdi`), so a German place reads right in an Arabic line. */
  meta: string[];
  href: string;
  chosen: boolean;
}

/** Step 1: one link card per service (kit `Card`, `interactive`): no radio group, no "Weiter". */
export function ServiceCards({ cards, chosenLabel }: { cards: ServiceCard[]; chosenLabel: string }) {
  return (
    <ul className="grid gap-3">
      {cards.map((card) => (
        <li key={card.id}>
          <Card tone="creator" interactive asChild className={card.chosen ? "border-emphasis border-creator-fg" : undefined}>
            <a href={card.href} aria-current={card.chosen ? "true" : undefined} className="grid gap-1">
              <span className="flex items-start justify-between gap-3">
                {/* What the creator wrote keeps its own direction: a Latin title in an Arabic flow reads in its order. */}
                <bdi className="text-body font-semibold text-pretty">{card.title}</bdi>
                {card.chosen ? (
                  <span className="flex shrink-0 items-center gap-1 text-small font-semibold">
                    <Icon icon={icons.confirm} size="sm" strong />
                    {chosenLabel}
                  </span>
                ) : null}
              </span>
              {card.description ? (
                <span className="line-clamp-2 text-small text-creator-fg-muted">
                  <bdi>{card.description}</bdi>
                </span>
              ) : null}
              <span className="text-small font-medium tabular-nums">
                {card.meta.map((part, index) => (
                  <Fragment key={`${String(index)}:${part}`}>
                    {index > 0 ? " · " : null}
                    <bdi>{part}</bdi>
                  </Fragment>
                ))}
              </span>
            </a>
          </Card>
        </li>
      ))}
    </ul>
  );
}

/** Step 2's "Wo?" and "Dauer": one compact row of links each, in the kit `Segmented` look. */
export function ChoiceRow({ label, items }: { label: string; items: { key: string; label: string; href: string; chosen: boolean }[] }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className="shrink-0 text-small font-semibold">{label}</span>
      <ul className="inline-flex max-w-full items-stretch gap-0.5 overflow-x-auto overscroll-x-contain rounded-creator-button bg-creator-surface-2 p-0.5">
        {items.map((item) => (
          <li key={item.key} className="flex">
            <a
              href={item.href}
              data-keeps-day
              aria-current={item.chosen ? "true" : undefined}
              className={[
                // The ring sits inside the edge (as the kit Segmented draws it): the row scrolls, and would cut one outside.
                // A finger reaches 44 px through the track's 2 px above and below: the `::before` reaches past them and
                // the scrolling track trims it to its own edge. Drawn 44 px high, the two rows put Chili's first time
                // below a 360 × 640 screen (§8).
                "relative inline-flex min-h-control-md items-center gap-1 whitespace-nowrap rounded-creator-button border px-3 text-small font-medium transition-colors duration-micro [--color-focus:var(--creator-fg)] before:absolute before:inset-0 focus-visible:focus-field motion-reduce:transition-none pointer-coarse:min-w-touch-target pointer-coarse:justify-center pointer-coarse:before:-inset-y-1",
                item.chosen ? "border-creator-line-strong bg-creator-surface font-semibold text-creator-fg forced-colors:outline" : "border-transparent text-creator-fg-muted hover:text-creator-fg",
              ].join(" ")}
            >
              {item.chosen ? <Icon icon={icons.confirm} size="xs" strong /> : null}
              {item.label}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface MonthTableProps {
  caption: string;
  heads: string[];
  names: string[];
  /** Weeks of seven cells, the week's first day first; null outside the month. */
  weeks: (MonthCell | null)[][];
  previous: { label: string; href: string } | null;
  next: { label: string; href: string } | null;
  legend: string | null;
  glyphs: { previous: ReactNode; next: ReactNode };
}

export interface MonthCell {
  day: string;
  number: string;
  label: string;
  href: string | null;
  struck: boolean;
  chosen: boolean;
  today: boolean;
}

/**
 * The month as a `<table>` of links (ADR 0110 §8): without JavaScript, and until the island draws the kit grid. A day
 * that can be chosen is a hairline tile, as in the week strip and the kit grid; a day already over a plain number.
 */
export function MonthTable({ caption, heads, names, weeks, previous, next, legend, glyphs }: MonthTableProps) {
  // 40 px drawn, 44 px (48 on touch) to hit, as the strip's arrows.
  const arrow =
    "relative inline-flex size-control-md items-center justify-center rounded-creator-button text-creator-fg [--color-focus:var(--creator-fg)] focus-visible:focus-ring before:absolute before:-inset-0.5 pointer-coarse:before:-inset-1";
  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        {previous ? (
          <a href={previous.href} data-keeps-day aria-label={previous.label} className={arrow}>
            {glyphs.previous}
          </a>
        ) : (
          <span aria-hidden className="size-control-md" />
        )}
        <p className="text-small font-semibold">{caption}</p>
        {next ? (
          <a href={next.href} data-keeps-day aria-label={next.label} className={arrow}>
            {glyphs.next}
          </a>
        ) : (
          <span aria-hidden className="size-control-md" />
        )}
      </div>
      <table className="w-full table-fixed border-separate border-spacing-x-0 border-spacing-y-0.5">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {heads.map((head, index) => (
              <th key={names[index] ?? head} scope="col" className="pb-1 text-caption text-creator-fg-muted">
                <span aria-hidden>{head}</span>
                <span className="sr-only">{names[index]}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, row) => (
            <tr key={week.find(Boolean)?.day ?? String(row)}>
              {week.map((cell, column) => {
                if (!cell) return <td key={`empty-${String(column)}`} />;
                const shape = "relative flex min-h-touch-target w-full flex-col items-center justify-center gap-0.5 rounded-creator-card py-1 text-small tabular-nums";
                const mark = cell.chosen ? (
                  <Icon icon={icons.confirm} size="xs" strong />
                ) : cell.struck ? (
                  <span aria-hidden className="text-caption leading-none">
                    –
                  </span>
                ) : (
                  <span aria-hidden className="h-icon-xs" />
                );
                const number = <span className={cell.struck ? "line-through" : undefined}>{cell.number}</span>;
                return (
                  <td key={cell.day}>
                    {cell.href ? (
                      <a
                        href={cell.href}
                        data-day={cell.day}
                        aria-current={cell.chosen ? "date" : undefined}
                        aria-label={cell.label}
                        className={`${shape} [--color-focus:var(--creator-fg)] focus-visible:focus-ring ${cell.chosen ? "border-emphasis border-creator-accent-edge bg-creator-accent font-semibold text-creator-accent-fg" : `border border-creator-line font-medium hover:border-creator-line-strong hover:bg-creator-surface-2 ${cell.today ? "font-bold" : ""}`}`}
                      >
                        {number}
                        {mark}
                      </a>
                    ) : (
                      <span aria-label={cell.label} role="img" className={`${shape} text-creator-fg-muted`}>
                        {number}
                        {mark}
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {legend ? (
        <p className="text-caption text-creator-fg-muted">
          <span aria-hidden>– </span>
          {legend}
        </p>
      ) : null}
    </div>
  );
}

/** The creator's contact ways (call and e-mail from the page's contact block or legal notice). */
export function ContactWays({ title, ways }: { title: string; ways: { href: string; label: string; detail: string }[] }) {
  if (ways.length === 0) return null;
  return (
    <div className="grid gap-1">
      <p className="text-small font-semibold">{title}</p>
      <ul className="flex flex-wrap gap-x-4">
        {ways.map((way) => (
          <li key={way.href}>
            <a href={way.href} className={LINK}>
              {way.label}
              <bdi dir="ltr" className="font-regular text-creator-fg-muted">
                {way.detail}
              </bdi>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * A note in the flow: a frame and a glyph, never colour alone. Something that changed under the visitor (a stale time,
 * a changed service) takes the strong frame; a `quiet` one (what a preview cannot offer) the cards' own hairline.
 */
export function Note({ glyph, children, quiet = false }: { glyph: ReactNode; children: ReactNode; quiet?: boolean }) {
  return (
    <div role="status" className={`flex items-start gap-2 rounded-creator-card border p-4 text-small font-medium ${quiet ? "border-creator-line" : "border-emphasis border-creator-fg"}`}>
      {glyph}
      <div className="grid gap-2">{children}</div>
    </div>
  );
}

/** The flow's foot: the creator's legal notice, Linkyo's privacy notice, the report form, "Link erneut senden". */
export function FlowFoot({ links, linkAgain, revoke }: { links: { href: string; label: string }[]; linkAgain: ReactNode; revoke: { href: string; label: ReactNode } | null }) {
  return (
    <footer className="mx-auto grid w-full max-w-creator gap-4 border-t border-creator-line px-creator-gutter py-6 text-small md:max-w-column-wide">
      {linkAgain}
      {/* A button on a line of its own, above the legal links and unlike them: it stands out (§ 356a (1) BGB). */}
      {revoke ? (
        <a href={revoke.href} data-booking-revoke="" className={`${OUTLINED} justify-self-start`}>
          {revoke.label}
        </a>
      ) : null}
      <ul className="flex flex-wrap gap-x-4">
        {links.map((link) => (
          <li key={link.href}>
            {/* At least 44 px wide too: the Arabic "إبلاغ" is a short word. */}
            <a href={link.href} className={`${LINK} min-w-touch-target justify-center`}>
              {link.label}
            </a>
          </li>
        ))}
      </ul>
    </footer>
  );
}

/** The flow's filled button in the creator's accent (the step-2 bar's "Weiter"), for a link. */
export const FILLED =
  "inline-flex min-h-control-xl items-center justify-center gap-2 rounded-creator-button border border-creator-accent-edge bg-creator-accent px-6 text-body font-semibold text-creator-accent-fg [--color-focus:var(--creator-fg)] focus-visible:focus-ring";

export interface PreviewEndProps {
  title: string;
  progress: ProgressProps;
  /** The summary card's title and its rows (Leistung, Ort, Datum, Uhrzeit, Dauer, Preis). */
  chosen: string;
  rows: [string, ReactNode][];
  body: string;
  /** What to choose on the business's own booking site (the studio or a home visit). */
  asks: string;
  outside: { href: string; label: string; address: string; glyph: ReactNode };
  back: { href: string; label: string; glyph: ReactNode };
}

/**
 * A booking preview's step 3 (features/bookings/previews.ts): no form, no field, no button that sends anything. The
 * choices so far, what happens instead, and the way to the business's own booking site, its address in words under it.
 */
export function PreviewEnd({ title, progress, chosen, rows, body, asks, outside, back }: PreviewEndProps) {
  return (
    <div data-booking-preview-end="" className="grid gap-4">
      <h1 id="flow-title" tabIndex={-1} className="font-creator-display text-h2 font-semibold text-balance focus:outline-none">
        {title}
      </h1>
      <Progress {...progress} />
      <section aria-labelledby="summary-title" className="grid gap-3 rounded-creator-card border border-creator-line bg-creator-surface p-4">
        <h2 id="summary-title" className="text-title">
          {chosen}
        </h2>
        <dl className="grid gap-2 text-small">
          {rows.map(([term, value]) => (
            <div key={term} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3">
              <dt className="text-creator-fg-muted">{term}</dt>
              <dd className="font-medium text-pretty tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <div className="grid gap-1">
        <p className="text-body text-pretty">{body}</p>
        <p className="text-small text-pretty text-creator-fg-muted">{asks}</p>
      </div>
      <div className="grid justify-items-start gap-2">
        <a href={outside.href} data-booking-outside="" className={FILLED}>
          {outside.label}
          {outside.glyph}
        </a>
        <bdi dir="ltr" className="text-small text-creator-fg-muted">
          {outside.address}
        </bdi>
      </div>
      <p>
        <a href={back.href} className={LINK}>
          {back.glyph}
          {back.label}
        </a>
      </p>
    </div>
  );
}
