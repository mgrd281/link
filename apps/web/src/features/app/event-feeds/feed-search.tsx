"use client";

import type { EventFeedProvider } from "@linkyo/blocks/rules";
import { Badge, Button, Icon, icons, TextField } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";

import { FEEDS_PER_ACCOUNT } from "@/features/event-feeds/limits";
import type { FeedApiError, FeedArtist, FeedResult, LookupResult } from "@/features/event-feeds/types";

import { feedLabel, feedText, refusalKey, retryHelps, sampleNames, waitMinutes, type FeedKey } from "./feed-messages";
import { oneAtATime } from "./one-at-a-time";
import { SAMPLE_ARTISTS } from "./sample";

/**
 * The artist search of the events form's panel (ADR 0104, spec §3.2): a name or a provider's artist link, at most ten
 * results, each with the provider's page and "Verbinden". It sits inside the sheet's form, so it is a search landmark,
 * not a form of its own: Enter in the field searches and never saves the sheet (and not while an input method is still
 * composing). A pasted artist link's own artist is marked and listed first; nothing connects without a tap.
 */

/** A refusal as the panel shows it: the message and its values. */
export interface Refusal {
  key: FeedKey;
  minutes?: number;
  max?: number;
}

export const refusalOf = (result: { error: FeedApiError; retryAfter?: number; max?: number }): Refusal => ({
  key: refusalKey(result.error),
  minutes: waitMinutes(result.retryAfter),
  max: result.max ?? FEEDS_PER_ACCOUNT,
});

const RESULTS_MAX = 10;
const QUERY_MAX = 200;

/** A standalone link in the dashboard: body coloured, bold, with an icon (ADR 0062). */
const consoleLink =
  "inline-flex min-h-touch-target items-center gap-2 rounded-sm text-small font-semibold text-link transition-colors duration-micro hover:text-link-hover focus-visible:focus-ring";

export interface FeedSearchProps {
  provider: EventFeedProvider;
  /** The demo: only the sample artists are found, and the panel says so. */
  sample: boolean;
  lookup: (query: string) => Promise<FeedResult<LookupResult>>;
  /** Connects the artist; answers the refusal, or null once the panel has taken the artist. */
  connect: (artist: FeedArtist) => Promise<Refusal | null>;
  /** What the field starts with (a pasted artist link, the name of an artist to find again). */
  initial?: string | undefined;
  /** Searches for `initial` at once. */
  searchNow?: boolean | undefined;
  /** Words above the field (the lead, or why the panel asks again). */
  intro?: ReactNode;
  /** Focus the field once shown (after "Trennen", spec §3.2). */
  focusNow?: boolean | undefined;
}

export function FeedSearch({ provider, sample, lookup, connect, initial = "", searchNow = false, intro, focusNow = false }: FeedSearchProps) {
  const t = useTranslations("app.feeds");
  const tApp = useTranslations("app");
  const locale = useLocale();
  const [query, setQuery] = useState(initial);
  // A pasted artist link is searched for at once (the Add sheet's hint, spec §3.3): busy from the start.
  const [busy, setBusy] = useState(searchNow && initial.trim() !== "");
  const [found, setFound] = useState<LookupResult | null>(null);
  const [problem, setProblem] = useState<Refusal | null>(null);
  const [connecting, setConnecting] = useState<string | null>(null);
  const [rowProblem, setRowProblem] = useState<{ id: string; refusal: Refusal } | null>(null);
  // Only the latest search's answer is shown.
  const asked = useRef(0);
  // One connect at a time: Enter or Space on a busy "Verbinden" starts no second one.
  const [single] = useState(oneAtATime);
  const field = useRef<HTMLInputElement>(null);

  /** Shows the answer to search number `seq`, unless a later one was asked. */
  const answer = (seq: number, result: FeedResult<LookupResult>) => {
    if (seq !== asked.current) return;
    setBusy(false);
    if (result.ok) setFound(result.value);
    else {
      setFound(null);
      setProblem(refusalOf(result));
    }
  };

  const search = (text: string) => {
    const q = text.trim();
    if (q === "") {
      field.current?.focus();
      return;
    }
    const seq = ++asked.current;
    setBusy(true);
    setProblem(null);
    setRowProblem(null);
    void lookup(q).then((result) => answer(seq, result));
  };

  const start = useEffectEvent(() => {
    if (focusNow) field.current?.focus();
    const q = initial.trim();
    if (!searchNow || q === "") return;
    const seq = ++asked.current;
    void lookup(q).then((result) => answer(seq, result));
  });
  useEffect(() => {
    start();
  }, []);

  const tap = (artist: FeedArtist) =>
    single(async () => {
      setConnecting(artist.id);
      setRowProblem(null);
      const refusal = await connect(artist);
      setConnecting(null);
      if (refusal) setRowProblem({ id: artist.id, refusal });
    });

  const values = (refusal: Refusal) => ({ provider, minutes: refusal.minutes, max: refusal.max });
  // The artist a pasted link names comes first, then the provider's order.
  const artists = found ? [...found.artists].sort((a, b) => Number(b.id === found.match) - Number(a.id === found.match)).slice(0, RESULTS_MAX) : [];

  // Every grid here has one shrinkable column (grid-cols-1, minmax(0, 1fr)): an implicit column would be as wide as the
  // search row's widest content and push the field, the button and the results past the sheet's edge on a 320 px phone
  // (WCAG 1.4.10), in Arabic past its start.
  return (
    <div className="grid grid-cols-1 gap-4">
      {intro}
      <div role="search" aria-label={feedLabel(t, "searchLabel", { provider })} className="flex items-end gap-2">
        <TextField
          ref={field}
          label={feedLabel(t, "searchLabel", { provider })}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            // Enter searches instead of saving the sheet; not while an input method is composing.
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.stopPropagation();
              search(query);
            }
          }}
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          maxLength={QUERY_MAX}
          aria-busy={busy || undefined}
          variant="outline"
          size="auto"
          className="min-w-0 flex-1"
        />
        <Button variant="tinted" size="md" icon={icons.search} loading={busy} onClick={() => search(query)}>
          {t("search")}
        </Button>
      </div>
      {problem ? (
        <div role="alert" className="grid gap-2">
          <p className="flex items-start gap-2 text-small font-regular text-fg">
            <Icon icon={icons.warning} size="sm" className="mt-0.5 shrink-0" />
            <span>{feedText(t, problem.key, values(problem))}</span>
          </p>
          {retryHelps(problem.key) ? (
            <Button variant="tinted" size="sm" icon={icons.refresh} className="justify-self-start" onClick={() => search(query)}>
              {t("retry")}
            </Button>
          ) : null}
        </div>
      ) : null}
      <p role="status" className={found ? "text-small font-regular text-fg-secondary" : "sr-only"}>
        {found ? t("resultsCount", { count: artists.length }) : null}
      </p>
      {found && artists.length === 0 ? <p className="text-small font-regular text-fg-secondary">{t("noResults")}</p> : null}
      {artists.length > 0 ? (
        // Safari (VoiceOver) drops the list semantics of a <ul> without bullets unless the role is set.
        // eslint-disable-next-line jsx-a11y/no-redundant-roles -- see above
        <ul role="list" className="grid grid-cols-1 gap-2">
          {artists.map((artist) => {
            const upcoming = artist.upcoming === null ? null : t("upcoming", { count: artist.upcoming });
            const busyHere = connecting === artist.id;
            const refused = rowProblem?.id === artist.id ? rowProblem.refusal : null;
            return (
              <li key={`${artist.provider}:${artist.id}`} className="grid grid-cols-1 gap-2 rounded-lg border border-line p-4">
                <span className="flex flex-wrap items-center gap-2">
                  <bdi dir="auto" className="min-w-0 break-words text-body font-semibold">
                    {artist.name}
                  </bdi>
                  {artist.id === found?.match ? (
                    <Badge size="sm" tone="primary">
                      {t("matchesLink")}
                    </Badge>
                  ) : null}
                </span>
                {artist.genre || upcoming ? (
                  <span className="text-small font-regular text-fg-secondary">
                    {artist.genre ? <bdi dir="auto">{artist.genre}</bdi> : null}
                    {artist.genre && upcoming ? " · " : null}
                    {upcoming}
                  </span>
                ) : null}
                <span className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                  {artist.url ? (
                    <a href={artist.url} target="_blank" rel="noopener noreferrer" className={consoleLink}>
                      <span>{feedText(t, "openOnProvider", { provider: artist.provider })}</span>
                      <Icon icon={icons.external} size="sm" />
                      <span className="sr-only">{tApp("newTab")}</span>
                    </a>
                  ) : (
                    <span />
                  )}
                  <Button
                    variant="primary"
                    size="md"
                    loading={busyHere}
                    disabled={connecting !== null && !busyHere}
                    // The name starts with the words on the button (WCAG 2.5.3) and says whom it connects.
                    aria-label={busyHere ? undefined : feedLabel(t, "connectName", { provider: artist.provider, name: artist.name })}
                    onClick={() => void tap(artist)}
                  >
                    {busyHere ? t("connecting") : t("connect")}
                  </Button>
                </span>
                {refused ? (
                  <p role="alert" className="flex items-start gap-2 text-small font-regular text-fg">
                    <Icon icon={icons.warning} size="sm" className="mt-0.5 shrink-0" />
                    <span>{feedText(t, refused.key, values(refused))}</span>
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {sample ? (
        <p className="text-small font-regular text-fg-secondary">
          {feedText(t, "sampleNote", { provider, names: sampleNames(SAMPLE_ARTISTS.map((artist) => artist.name), locale) })}
        </p>
      ) : null}
    </div>
  );
}
