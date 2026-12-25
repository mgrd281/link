import { FEED_PROVIDER_NAMES, type EventFeedProvider } from "@linkyo/blocks/rules";
import { createElement, type ReactNode } from "react";

import type { FeedApiError } from "@/features/event-feeds/types";

/**
 * Tour dates' words (ADR 0104, spec §8): every `app.feeds` message takes the provider as `{provider}`, never its name
 * written in, so Eventim or Bandsintown need no new words. Names (an artist's, the provider's) are Latin with
 * punctuation or digits ("P!nk", "Blink-182") and sit in Arabic sentences, so every one is isolated: `<bdi>` in visible
 * text (`feedText`), first-strong isolates U+2068 … U+2069 in strings that cannot hold elements (`feedLabel`: an
 * `aria-label`, a status line's words).
 */

/** The keys of `app.feeds` (spec §8.1), in the catalogue's order. */
export const FEED_KEYS = [
  "title",
  "lead",
  "fromLink",
  "searchLabel",
  "search",
  "resultsCount",
  "upcoming",
  "matchesLink",
  "openOnProvider",
  "connect",
  "connectName",
  "connecting",
  "connected",
  "linksTakenOver",
  "count",
  "updated",
  "refresh",
  "refreshed",
  "unchanged",
  "tooSoon",
  "disconnect",
  "disconnectName",
  "disconnected",
  "syncedTitle",
  "syncedNote",
  "showOnPage",
  "hiddenRow",
  "duplicate",
  "duplicateNote",
  "offsaleRow",
  "offsaleOnPage",
  "rescheduledRow",
  "rescheduledOwnDate",
  "fresh",
  "freshCount",
  "freshArrived",
  "removeDuplicates",
  "duplicatesRemoved",
  "capped",
  "emptyFeed",
  "ownTitle",
  "ownHint",
  "shownAbove",
  "pending",
  "confirm",
  "prepare",
  "planned",
  "error",
  "gone",
  "stale",
  "unavailable",
  "soon",
  "failed",
  "retry",
  "rateLimited",
  "quota",
  "accountQuota",
  "tooMany",
  "notFound",
  "noResults",
  "invalidLink",
  "sample",
  "sampleNote",
  "sampleDates",
] as const;

export type FeedKey = (typeof FEED_KEYS)[number];

/** What a feed message may be given. `provider` is the provider's id; its written name is filled in here. */
export interface FeedValues {
  provider: EventFeedProvider;
  /** The artist's name as the provider writes it. */
  name?: string | undefined;
  count?: number | undefined;
  total?: number | undefined;
  max?: number | undefined;
  minutes?: number | undefined;
  /** A relative time from `useFormatter().relativeTime` ("vor 2 Stunden"). */
  when?: string | undefined;
  /** A day from `useFormatter().dateTime`. */
  date?: string | undefined;
  /** The demo's sample artists, already joined (`sampleNames`). */
  names?: string | undefined;
  /** How many days a show counts as new (FRESH_DAYS). */
  days?: number | undefined;
}

type Plain = Record<string, string | number | Date>;

/** The part of next-intl's translator these helpers use (any namespace's translator fits, `app.feeds` is meant). */
export interface FeedTranslator {
  rich(key: string, values: Record<string, string | number | Date | ((chunks: ReactNode) => ReactNode)>): ReactNode;
  markup(key: string, values: Record<string, string | number | Date | ((chunks: string) => string)>): string;
}

const FIRST_STRONG_ISOLATE = "⁨";
const POP_DIRECTIONAL_ISOLATE = "⁩";

/** A name inside a string: first-strong isolate, so "Blink-182" keeps its order in an Arabic sentence. */
export const isolated = (text: string): string => `${FIRST_STRONG_ISOLATE}${text}${POP_DIRECTIONAL_ISOLATE}`;

/** The `<bdi>` of visible text. */
const bdi = (chunks: ReactNode): ReactNode => createElement("bdi", null, chunks);

function filled({ provider, ...rest }: FeedValues): Plain {
  const values: Plain = { provider: FEED_PROVIDER_NAMES[provider] };
  for (const [key, value] of Object.entries(rest)) if (value !== undefined) values[key] = value;
  return values;
}

/** A feed message as visible text: names and the provider in `<bdi>`. */
export function feedText(t: FeedTranslator, key: FeedKey, values: FeedValues): ReactNode {
  return t.rich(key, { ...filled(values), bdi });
}

/** A feed message as a plain string (an `aria-label`, a status line): names and the provider between U+2068 and U+2069. */
export function feedLabel(t: FeedTranslator, key: FeedKey, values: FeedValues): string {
  return t.markup(key, { ...filled(values), bdi: isolated });
}

/** The demo's sample artists as one phrase in the dashboard's language ("A, B und C"), each name isolated. */
export function sampleNames(names: readonly string[], locale: string): string {
  return new Intl.ListFormat(locale, { type: "conjunction" }).format(names.map(isolated));
}

/** Minutes to wait, from a refusal's seconds (at least one). */
export const waitMinutes = (seconds: number | undefined): number => Math.max(1, Math.ceil((seconds ?? 60) / 60));

/**
 * The words of a refusal (spec §3.2). A search too short to send finds no one; a session or a provider that cannot
 * answer right now (unauthorized, busy, inactive) is "not answering, try again".
 */
export function refusalKey(error: FeedApiError): FeedKey {
  switch (error) {
    case "invalid":
      return "noResults";
    case "invalidLink":
    case "rateLimited":
    case "accountQuota":
    case "quota":
    case "notFound":
    case "tooMany":
    case "tooSoon":
    case "unavailable":
      return error;
    case "unauthorized":
    case "busy":
    case "inactive":
    case "failed":
      return "failed";
  }
}

/** Whether "Noch einmal" helps after this refusal: a provider that did not answer, or a short wait. */
export const retryHelps = (key: FeedKey): boolean => key === "failed" || key === "rateLimited";
