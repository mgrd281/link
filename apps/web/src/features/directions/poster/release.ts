import type { BlockOf, Platform } from "@linkyo/blocks";
import { isUpcoming, releaseDaysLeft, releasePhase, type ReleasePhase } from "@linkyo/blocks/release";

import { platformName } from "../shared/platforms";

/*
 * What a music block says about its release on a creator page (ADR 0099): "Erscheint am 5. Feb. · noch 3 Tage",
 * "Erscheint morgen", "Ab heute erhältlich", and the names its platform buttons are announced by. Drawn on the server
 * from the render's `now` (cards.tsx); nothing here ticks or runs in the browser on creator pages, and the words
 * (`creator.release`) are left out of the creator and website client groups (i18n/client-messages.ts).
 *
 * No "use client" and no React: callers pass their own translator (`say`), built from `useTranslations("creator")`:
 *   const say: Say = (key, values) => t(key as never, values as never);
 */

/** A translator over the `creator` namespace: keys are relative to it ("release.soon", "listenOn"). */
export type Say = (key: string, values?: Record<string, string | number>) => string;

/** The phases a page says something of its own about; "out" reads "Out now", as before this feature. */
export type ReleaseShown = Exclude<ReleasePhase, "out">;

/** A release's status line: its phase, its words, its day for `<time dateTime>`, and whether pre-save is active. */
export interface ReleaseStatus {
  phase: ReleaseShown;
  text: string;
  /** The release day as stored (YYYY-MM-DD). */
  dateTime: string;
  /** Upcoming and switched on by the creator: the platform buttons are named as pre-save links. */
  presave: boolean;
}

/** The locale dates and counts are written in: Arabic with Latin digits (one digit system per line), the others as they are. */
export const releaseLocale = (locale: string): string => (locale === "ar" ? "ar-u-nu-latn" : locale);

/**
 * A release day as its page writes it: "5. Feb.", "Feb 5", "5 فبراير", with the year when asked ("5. Feb. 2028").
 * A calendar day, read at noon UTC and written in UTC, so no zone moves it to the day before or after.
 */
export function releaseDateText(releaseDate: string, locale: string, withYear: boolean): string {
  return new Intl.DateTimeFormat(releaseLocale(locale), {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
    calendar: "gregory",
  }).format(Date.parse(`${releaseDate}T12:00:00Z`));
}

/**
 * The status of a music block's release at `now`: null without a date, for a date that is not a real day and once it
 * is out (the page then says "Out now", as it always did). The count is passed formatted (`count`) beside the number
 * that picks the plural (`days`), so Arabic writes it with the same digits as the date.
 */
export function releaseStatus(block: Pick<BlockOf<"music">, "releaseDate" | "presave">, now: Date, locale: string, say: Say): ReleaseStatus | null {
  const { releaseDate } = block;
  const days = releaseDaysLeft(releaseDate, now);
  const phase = releasePhase(days);
  if (releaseDate === undefined || days === null || phase === null || phase === "out") return null;
  const text =
    phase === "soon"
      ? say("release.soon", { date: releaseDateText(releaseDate, locale, false), days, count: new Intl.NumberFormat(releaseLocale(locale)).format(days) })
      : phase === "later"
        ? say("release.later", { date: releaseDateText(releaseDate, locale, true) })
        : say(`release.${phase}`);
  return { phase, text, dateTime: releaseDate, presave: isUpcoming(phase) && block.presave === true };
}

/**
 * The name a platform button is announced by. It always contains the button's visible text, the platform's name (WCAG
 * 2.5.3 Label in Name): "Auf Spotify vorab speichern" while pre-save is active, "Auf Spotify anhören" otherwise.
 */
export function platformLabel(platform: Platform, presave: boolean, say: Say): string {
  return say(presave ? "release.presaveOn" : "listenOn", { platform: platformName(platform) });
}
