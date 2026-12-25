"use client";

import type { Block, BlockOf } from "@linkyo/blocks";
import { afterConnect, feedHolder, feedView, prunedHidden, sameShow, type FeedShow, type FeedView } from "@linkyo/blocks/event-feeds";
import { eventEnded } from "@linkyo/blocks/events";
import { EVENT_FEED_PROVIDERS, MAX_EVENT_DATES, type EventFeedProvider } from "@linkyo/blocks/rules";
import { Badge, Button, disconnectIcon, Icon, icons } from "@linkyo/ui";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { FEED_STALE_DAYS, FRESH_DAYS } from "@/features/event-feeds/limits";
import type { FeedArtist, FeedResult, FeedState, LookupResult } from "@/features/event-feeds/types";

import type { FeedClient } from "./client";
import { feedLabel, feedText, type FeedKey, type FeedValues } from "./feed-messages";
import { FeedRows } from "./feed-rows";
import { FeedSearch, refusalOf, type Refusal } from "./feed-search";
import type { LivePage } from "./live-page";
import { oneAtATime } from "./one-at-a-time";
import { PanelSkeleton } from "./panel-skeleton";
import type { FeedPanelProps } from "./site-feed-panel";

/**
 * Tour dates in the events form (ADR 0104, spec §3.1, §3.2): the panel above the own dates. It searches the provider
 * for the artist, connects one (a draft change, saved with the sheet), lists the artist's synced shows with a switch
 * each, updates them and disconnects. One state at a time: unavailable ("Bald"), search, connected, shown above (an
 * earlier events block shows these dates), pending (the block names an artist this account has not connected) and, in
 * the team area's editors, which have no connected artists of their own, prepare (a connect only names the artist).
 *
 * Every change goes to the latest draft (answers arrive after renders), the status line says what happened, and focus
 * moves to the artist's name after a connect and to the search field after a disconnect.
 *
 * What it needs of the dashboard (the page's blocks, the account's feeds, the client's loader) comes in as props from
 * `SiteFeedPanel` (./site-feed-panel.tsx).
 */

type Events = BlockOf<"events">;
type Show = Events["items"][number];

const DAY_MS = 86_400_000;

/**
 * Disconnect's icon: a broken chain link, straight from lucide, because the registry in @linkyo/ui is on every first
 * load and this panel is not (ADR 0104, Budgets). It points nowhere, so it never mirrors.
 */
export const DISCONNECT_ICON = disconnectIcon;

const PROVIDER: EventFeedProvider = EVENT_FEED_PROVIDERS[0];
const DATE = { day: "numeric", month: "long", year: "numeric" } as const;

/** How many upcoming shows the feed has for this block: shown, hidden, duplicates and those past the page's cap. */
export const syncedCount = (view: FeedView): number => view.shown.length + view.hidden.length + view.duplicates.length + view.capped;

/**
 * The new shows the panel marks (ADR 0104, "Follow-up: new shows"): those of the feed's new ones (`fresh`) that the
 * merged list puts on the page, so never one that is hidden, a duplicate of an own show, past the page's cap or over,
 * and none at all unless this block `holds` the feed (`holdsFeed`): a block switched off, out of its schedule or below
 * the one that shows the dates shows them to no visitor.
 */
export const freshOnPage = (state: Pick<FeedState, "fresh">, view: FeedView, holds: boolean): FeedShow[] =>
  holds ? view.shown.filter((show) => state.fresh.includes(show.id)) : [];

/**
 * The synced shows the page visitors get shows now (ADR 0104, follow-up "An offsale state"): none while no visitor
 * gets the page (`live.offline`: paused, taken off the web by the team, or the team's answer not in yet), while the
 * feed is gone, never read or stale (the page then shows only own dates), or when the live page's copy of this block
 * is missing (the team hid it), does not name the feed or does not hold it (`feedHolder`); else those the live block's
 * merge shows. `live` is `livePage` (./live-page: publishing's own `shownPage` and the team's decisions). A row says
 * "your page links to it without promising tickets" only for one of these, so an unsaved or unpublished change, a
 * paused page or a decision of the team never makes the sheet claim what visitors do not see.
 */
export function shownOnPage(live: LivePage, block: Events, state: FeedState, note: FeedNote, now: Date): ReadonlySet<string> {
  if (live.offline || note?.key === "gone" || note?.key === "failed" || note?.key === "stale") return new Set();
  const saved = live.blocks.find((candidate): candidate is Events => candidate.type === "events" && candidate.id === block.id);
  if (saved?.feed === undefined || feedHolder(live.blocks, saved.feed, now) !== saved.id) return new Set();
  return new Set(feedView(saved, state, now).shown.map((show) => show.id));
}

/** The one note a connected artist shows, the most important first (spec §3.2), or null. */
export type FeedNote = { key: "gone" | "failed" | "emptyFeed" } | { key: "stale" | "error"; date: Date } | { key: "capped"; total: number; max: number } | null;

export function feedNote(state: FeedState, view: FeedView, now: Date): FeedNote {
  if (state.status === "gone") return { key: "gone" };
  // Never read: the provider did not answer the first time.
  if (state.syncedAt === null) return { key: "failed" };
  const synced = new Date(state.syncedAt);
  if (now.getTime() - synced.getTime() > FEED_STALE_DAYS * DAY_MS) return { key: "stale", date: synced };
  if (state.status === "error") return { key: "error", date: synced };
  // More upcoming shows than the page takes (MAX_EVENT_DATES with the own ones), or than Linkyo keeps of the provider's
  // list (also MAX_EVENT_DATES: a full list whose provider counts more).
  const count = syncedCount(view);
  const total = Math.max(state.total ?? 0, count);
  if (view.capped > 0 || (state.items.length >= MAX_EVENT_DATES && total > count)) return { key: "capped", total, max: count - view.capped };
  if (count === 0) return { key: "emptyFeed" };
  return null;
}

/** The page with the draft block in it: in place of the saved one, or a new block where it will go (`at`). */
function withDraft(blocks: readonly Block[], block: Events, at: number | undefined): readonly Block[] {
  const index = blocks.findIndex((candidate) => candidate.id === block.id);
  const place = at ?? blocks.length;
  return index >= 0 ? blocks.map((candidate, i) => (i === index ? block : candidate)) : [...blocks.slice(0, place), block, ...blocks.slice(place)];
}

/**
 * Whether an earlier events block on the page shows this feed's dates (a duplicated block, a pasted copy): only the
 * first shown block that names a feed shows its dates (`feedHolder`). A new block is placed where it will go (`at`).
 */
export function shownAbove(blocks: readonly Block[], block: Events, at: number | undefined, now: Date): boolean {
  if (!block.feed) return false;
  const page = withDraft(blocks, block, at);
  const holder = feedHolder(page, block.feed, now);
  if (holder === null || holder === block.id) return false;
  return page.findIndex((candidate) => candidate.id === holder) < page.findIndex((candidate) => candidate.id === block.id);
}

/**
 * Whether this block shows its feed's dates to visitors (`feedHolder`: switched on, within its schedule and the first
 * shown block that names the feed), with the draft placed as in `shownAbove`. Only then does the panel mark new shows.
 */
export function holdsFeed(blocks: readonly Block[], block: Events, at: number | undefined, now: Date): boolean {
  return block.feed !== undefined && feedHolder(withDraft(blocks, block, at), block.feed, now) === block.id;
}

/** The own show a new events block starts with: what the form asks for first. */
const blankShow = (): Show => ({ date: "", city: "", venue: "", url: "", status: "onsale" });

/** What the panel reads and asks: the account's feeds in the dashboard, or a bare client in the team area. */
interface Source {
  available: boolean;
  loaded: boolean;
  failed: boolean;
  sample: boolean;
  /** The team area: a connect names the artist in the block only; the creator confirms it in their own account. */
  prepare: boolean;
  reload(): void;
  feedFor(ref: { provider: string; id: string }): FeedState | undefined;
  lookup(query: string, provider?: EventFeedProvider): Promise<FeedResult<LookupResult>>;
  connect(provider: EventFeedProvider, id: string): Promise<FeedResult<FeedState>>;
  refresh(provider: EventFeedProvider, id: string, reason: "button"): Promise<FeedResult<{ feed: FeedState; changed: boolean }>>;
}

const refused = (): Promise<FeedResult<never>> => Promise.resolve({ ok: false, error: "unavailable" });

/** The team area's editors (no EventFeedsProvider): the feed client itself, asked once whether connecting works. */
function usePrepareSource(wanted: boolean, loadFeedClient: () => Promise<FeedClient>): Source | null {
  const [state, setState] = useState<{ client: FeedClient; available: boolean } | "failed" | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    void loadFeedClient()
      .then(async (client) => {
        const listed = await client.list();
        return listed.ok ? { client, available: listed.value.available } : ("failed" as const);
      })
      .catch(() => "failed" as const)
      .then((next) => {
        if (live) setState(next);
      });
    return () => {
      live = false;
    };
  }, [wanted, attempt, loadFeedClient]);
  if (!wanted) return null;
  const ready = state !== null && state !== "failed" ? state : null;
  return {
    available: ready?.available ?? false,
    loaded: ready !== null,
    failed: state === "failed",
    sample: false,
    prepare: true,
    reload: () => {
      setState(null);
      setAttempt((current) => current + 1);
    },
    feedFor: () => undefined,
    lookup: (query, provider) => (ready ? ready.client.lookup(query, provider) : refused()),
    connect: refused,
    refresh: refused,
  };
}

export default function FeedPanel({ block, onChange, hint, blocks, at, live, feeds, loadFeedClient }: FeedPanelProps) {
  const t = useTranslations("app.feeds");
  const format = useFormatter();
  const prepared = usePrepareSource(feeds === null, loadFeedClient);
  const source: Source | null = feeds ? { ...feeds, prepare: false } : prepared;

  // The latest draft, page and callback, for answers that arrive after this render.
  const latest = useRef({ block, onChange, blocks, at });
  useLayoutEffect(() => {
    latest.current = { block, onChange, blocks, at };
  });
  /** A change made here: the next answer builds on it, even before the form shows it. */
  const emit = (next: Events) => {
    latest.current = { ...latest.current, block: next };
    latest.current.onChange(next);
  };

  // The status line: what a connect, an update, a disconnect or a removal did. A second time the same words differ by a
  // space no one sees, so they are read again.
  const [status, setStatus] = useState<{ text: string; times: number } | null>(null);
  const announce = (text: string) => setStatus((current) => ({ text, times: (current?.times ?? 0) + 1 }));

  // Focus after a connect (the artist's name) and after "remove duplicates" (the synced list's heading).
  const focusNext = useRef<"name" | "synced" | null>(null);
  const nameRef = useRef<HTMLParagraphElement>(null);
  const syncedRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const target = focusNext.current === "name" ? nameRef.current : focusNext.current === "synced" ? syncedRef.current : null;
    if (!target) return;
    focusNext.current = null;
    target.focus();
  });
  // After a disconnect the search field takes focus; a pasted link's hint counts only until the first connect or disconnect.
  const [touched, setTouched] = useState(false);
  const [focusSearch, setFocusSearch] = useState(false);
  const [busy, setBusy] = useState<"refresh" | "confirm" | null>(null);
  // One request at a time: Enter or Space on a busy button (which only stops the pointer) starts no second one.
  const [single] = useState(oneAtATime);
  const [problem, setProblem] = useState<Refusal | null>(null);
  // A pending artist the provider no longer knows: the search opens with its name.
  const [findAgain, setFindAgain] = useState(false);

  const ref = block.feed;
  const provider = ref?.provider ?? PROVIDER;
  const words = (key: FeedKey, values: Omit<FeedValues, "provider"> = {}) => feedText(t, key, { provider, ...values });
  const say = (key: FeedKey, values: Omit<FeedValues, "provider"> = {}) => feedLabel(t, key, { provider, ...values });
  const now = new Date();

  /** Connected (or, in the team area, named): the draft change, the status line, and focus on the name. */
  const connected = (feed: FeedState) => {
    const { block: next, takenOver } = afterConnect(latest.current.block, feed, touched ? undefined : hint);
    emit(next);
    const count = syncedCount(feedView(next, feed, new Date()));
    const parts = [say("connected", { name: feed.name, count })];
    if (takenOver > 0) parts.push(say("linksTakenOver", { count: takenOver }));
    announce(parts.join(" "));
    focusNext.current = "name";
    setTouched(true);
    setFocusSearch(false);
    setFindAgain(false);
    setProblem(null);
  };

  const connect = async (artist: FeedArtist): Promise<Refusal | null> => {
    if (!source) return { key: "failed" };
    if (source.prepare) {
      // Only the artist is named: its shows arrive once the creator confirms the connection in their own account.
      const { block: next } = afterConnect(latest.current.block, { ...artist, items: [], total: null, syncedAt: null }, touched ? undefined : hint);
      emit(next);
      announce(`${say("planned", { name: artist.name })} ${say("prepare")}`);
      focusNext.current = "name";
      setTouched(true);
      setFocusSearch(false);
      return null;
    }
    const result = await source.connect(artist.provider, artist.id);
    if (!result.ok) return refusalOf(result);
    connected(result.value);
    return null;
  };

  const confirm = () =>
    single(async () => {
      if (!source || !ref) return;
      setBusy("confirm");
      setProblem(null);
      const result = await source.connect(ref.provider, ref.id);
      setBusy(null);
      if (result.ok) connected(result.value);
      else if (result.error === "notFound") setFindAgain(true);
      else setProblem(refusalOf(result));
    });

  const refresh = () =>
    single(async () => {
      if (!source || !ref) return;
      setBusy("refresh");
      setProblem(null);
      const wasNew = new Set(source.feedFor(ref)?.fresh ?? []);
      const result = await source.refresh(ref.provider, ref.id, "button");
      setBusy(null);
      if (!result.ok) {
        setProblem(refusalOf(result));
        return;
      }
      if (!result.value.changed) {
        announce(say("unchanged"));
        return;
      }
      const read = new Date();
      const { block: draft, blocks: page, at: place } = latest.current;
      const view = feedView(draft, result.value.feed, read);
      const count = syncedCount(view);
      // New shows this read brought to the page (ADR 0104, "Follow-up: new shows"). Only a read that changed the shows
      // records new ones; an unchanged one says only that, never "Nothing has changed" beside "One date is new".
      const arrived = freshOnPage(result.value.feed, view, holdsFeed(page, draft, place, read)).filter((show) => !wasNew.has(show.id)).length;
      announce(arrived > 0 ? `${say("refreshed", { count })} ${say("freshArrived", { count: arrived })}` : say("refreshed", { count }));
    });

  const disconnect = () => {
    const { feed: _feed, ...rest } = latest.current.block;
    // A block without an artist needs a show of its own: it starts with an empty one again, as a new block does.
    emit({ ...rest, items: rest.items.length > 0 ? rest.items : [blankShow()] });
    announce(say("disconnected"));
    setTouched(true);
    setFocusSearch(true);
    setFindAgain(false);
    setProblem(null);
  };

  const toggle = (feed: FeedState, id: string, hide: boolean) => {
    const current = latest.current.block;
    if (!current.feed) return;
    const hidden = prunedHidden(current.feed.hidden, feed, { id, hide });
    const { hidden: _old, ...named } = current.feed;
    emit({ ...current, feed: hidden ? { ...named, hidden } : named });
  };

  const removeDuplicates = (view: FeedView) => {
    const current = latest.current.block;
    const at = new Date();
    const items = current.items.filter((item) => eventEnded(item, at) || !view.duplicates.some((show) => sameShow(item, show)));
    const removed = current.items.length - items.length;
    if (removed === 0) return;
    emit({ ...current, items });
    announce(say("duplicatesRemoved", { count: removed }));
    focusNext.current = "synced";
  };

  // A note describes the panel's state and is read where it stands; only a problem interrupts (role alert). What an
  // action did is said once, by the panel's own status line below: a note that were a live region too would speak
  // over it after a connect, and over the Add sheet's ticket notice when the panel first shows.
  const note = (icon: "info" | "warning", text: ReactNode, alert = false) => (
    <p role={alert ? "alert" : undefined} className="flex items-start gap-2 text-small text-fg">
      <Icon icon={icon === "info" ? icons.info : icons.warning} size="sm" className="mt-0.5 shrink-0 text-fg-secondary" />
      <span>{text}</span>
    </p>
  );
  const problemNote = problem ? note("warning", words(problem.key, { minutes: problem.minutes, max: problem.max }), true) : null;
  const disconnectButton = ref ? (
    <Button variant="destructive" size="sm" icon={DISCONNECT_ICON} aria-label={say("disconnectName", { name: ref.name })} onClick={disconnect}>
      {t("disconnect")}
    </Button>
  ) : null;
  /** The artist's line, where focus lands after a connect. */
  const artistLine = (content: ReactNode, className = "text-body font-semibold") => (
    <p ref={nameRef} tabIndex={-1} className={`${className} outline-none`}>
      {content}
    </p>
  );
  const soon = (
    <Badge size="sm" tone="outline">
      {t("soon")}
    </Badge>
  );
  const search = (initial: string | undefined, searchNow: boolean, intro: ReactNode) =>
    source ? (
      <FeedSearch
        provider={provider}
        sample={source.sample}
        lookup={(query) => source.lookup(query, provider)}
        connect={connect}
        initial={initial}
        searchNow={searchNow}
        intro={intro}
        focusNow={focusSearch}
      />
    ) : null;
  const lead = <p className="text-small text-fg-secondary">{words("lead")}</p>;

  let body: ReactNode;
  if (!source?.loaded) {
    body = source?.failed ? (
      <div className="grid gap-2">
        {note("warning", words("failed"), true)}
        <Button variant="tinted" size="sm" icon={icons.refresh} className="justify-self-start" onClick={() => source.reload()}>
          {t("retry")}
        </Button>
      </div>
    ) : (
      <PanelSkeleton />
    );
  } else if (ref && shownAbove(blocks, block, at, now)) {
    body = (
      <div className="grid gap-3">
        {note("info", words("shownAbove", { name: ref.name }))}
        <div>{disconnectButton}</div>
      </div>
    );
  } else if (ref && !source.available) {
    // A prepared page while connecting is off: the artist stays named, untouched.
    body = (
      <div className="grid gap-2">
        <p className="text-small font-semibold">{words("planned", { name: ref.name })}</p>
        <div className="flex flex-wrap items-start gap-2">
          <div className="min-w-0 flex-1">{note("info", words("unavailable"))}</div>
          {soon}
        </div>
      </div>
    );
  } else if (ref && source.prepare) {
    body = (
      <div className="grid gap-3">
        {artistLine(words("planned", { name: ref.name }), "text-small font-semibold")}
        {note("info", words("prepare"))}
        <div>{disconnectButton}</div>
      </div>
    );
  } else if (ref) {
    const state = source.feedFor(ref);
    if (!state) {
      body = findAgain ? (
        <div className="grid grid-cols-1 gap-3">
          {note("warning", words("notFound"), true)}
          {search(ref.name, true, null)}
          <div>{disconnectButton}</div>
        </div>
      ) : (
        <div className="grid gap-3">
          <p className="text-small text-fg">{words("pending", { name: ref.name })}</p>
          {/* 16 px between wrapped rows: a small button's touch area reaches 8 px past its edge (ADR 0104). */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-4">
            <Button variant="primary" size="md" loading={busy === "confirm"} onClick={() => void confirm()}>
              {t("confirm")}
            </Button>
            {disconnectButton}
          </div>
          {problemNote}
        </div>
      );
    } else {
      const view = feedView(block, state, now);
      const count = syncedCount(view);
      const fresh = freshOnPage(state, view, holdsFeed(blocks, block, at, now));
      const synced = state.syncedAt === null ? null : new Date(state.syncedAt);
      const shown = feedNote(state, view, now);
      const gone = shown?.key === "gone";
      const onPage = shownOnPage(live, block, state, shown, now);
      body = (
        <div className="grid grid-cols-1 gap-4">
          <div className="grid gap-1">
            {artistLine(<bdi dir="auto">{state.name}</bdi>)}
            <p className="text-small text-fg-secondary">
              {t("count", { count })}
              {synced ? ` · ${t("updated", { when: format.relativeTime(synced, now) })}` : null}
            </p>
            {!gone && fresh.length > 0 ? <p className="text-small font-regular text-fg-secondary">{words("freshCount", { count: fresh.length, days: FRESH_DAYS })}</p> : null}
          </div>
          {/* On a touch screen a small button's target reaches 8 px above and below it, so wrapped rows keep 16 px
              between them and two targets never overlap: a tap just under "Jetzt aktualisieren" is never "Trennen".
              (Trennen changes only the sheet's draft; closing the sheet without saving takes it back.) */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-4">
            {gone ? null : (
              <Button variant="tinted" size="sm" icon={icons.refresh} loading={busy === "refresh"} onClick={() => void refresh()}>
                {t("refresh")}
              </Button>
            )}
            {disconnectButton}
          </div>
          {problemNote}
          {shown === null
            ? null
            : shown.key === "gone"
              ? note("warning", words("gone", { name: state.name }), true)
              : shown.key === "failed"
                ? note("warning", words("failed"))
                : shown.key === "stale" || shown.key === "error"
                  ? note("warning", words(shown.key, { date: format.dateTime(shown.date, DATE) }))
                  : shown.key === "capped"
                    ? note("info", words("capped", { total: shown.total, max: shown.max }))
                    : note("info", words("emptyFeed", { name: state.name }))}
          {gone ? search(state.name, false, null) : null}
          {!gone && count > 0 ? (
            <div className="grid gap-2">
              <h3 ref={syncedRef} tabIndex={-1} className="text-small font-semibold text-fg-secondary outline-none">
                {words("syncedTitle")}
              </h3>
              <FeedRows
                view={view}
                provider={state.provider}
                onPage={onPage}
                fresh={new Set(fresh.map((show) => show.id))}
                onToggle={(id, hide) => toggle(state, id, hide)}
              />
              {/* The demo's sample artists are made up: the panel says their dates come from no provider, though the
                  preview names one under them as it would under real dates (ADR 0104, Demo). */}
              <p className="text-small text-fg-secondary">{words(source.sample ? "sampleDates" : "syncedNote")}</p>
              {view.duplicates.length > 0 ? (
                <Button variant="tinted" size="sm" icon={icons.delete} className="justify-self-start" onClick={() => removeDuplicates(view)}>
                  {t("removeDuplicates", { count: view.duplicates.length })}
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      );
    }
  } else if (!source.available) {
    body = (
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">{note("info", words("unavailable"))}</div>
        {soon}
      </div>
    );
  } else {
    const fromLink = hint && !touched ? hint : undefined;
    body = search(
      fromLink?.url,
      fromLink !== undefined,
      <>
        {lead}
        {fromLink ? note("info", words("fromLink")) : null}
      </>,
    );
  }

  return (
    <fieldset className="grid min-w-0 grid-cols-1 gap-4">
      <legend className="mb-4 flex flex-wrap items-center gap-2">
        <span className="text-body font-semibold">{words("title")}</span>
        {source?.sample ? <Badge size="sm">{t("sample")}</Badge> : null}
      </legend>
      {body}
      <p role="status" className="sr-only">
        {status ? `${status.text}${status.times % 2 === 0 ? " " : ""}` : null}
      </p>
    </fieldset>
  );
}
