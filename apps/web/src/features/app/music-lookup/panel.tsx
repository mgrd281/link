"use client";

import type { BlockOf } from "@linkyo/blocks";
import { Badge, Button, cn, Icon, icons, TextField } from "@linkyo/ui";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { PlatformGlyph, platformName } from "@/features/directions/shared/platforms";
import { isProxiedImage } from "@/features/directions/shared/remote-images";
import { looksLikeMusicLink } from "@/features/music-links/identify";
import type { MusicAvailability, MusicLookupError, MusicLookupResult, MusicStore, MusicSuggestion } from "@/features/music-links/types";

import { addable, applyLookup, fillable, MAX_LINKS, type Filled } from "./apply";
import { createLiveMusicClient, type AccessToken, type MusicClient } from "./client";
import { createSampleMusicClient, SAMPLE_EP_URL, SAMPLE_SONG_URL } from "./sample";

/**
 * The smart music link's panel at the top of the music block's sheet (ADR 0123), loaded the first time a music sheet
 * shows it (`lookup-lazy.tsx`). One field for one release link and a button; a recognised music link pasted into the
 * field searches at once. The answer lists each store found, the address shortened, a "please check" tag for name
 * matches and a checkbox (ticked for code matches, not for name matches). "Add N links" changes the block once (one
 * undo step, with an Undo right here); nothing goes live until the sheet is saved. Stores that are not set up or found
 * nothing are named plainly; Anghami is never searched and gets a row to paste its link into.
 *
 * It sits inside the sheet's form: the field is a search landmark, not a form, so Enter searches and never saves.
 */

type Music = BlockOf<"music">;

export interface MusicLookupPanelProps {
  block: Music;
  onChange: (block: Music) => void;
  /** The demo (no real accounts): the sample resolver, no network. */
  demo: boolean;
  accessToken: AccessToken;
}

interface Problem {
  error: MusicLookupError;
  store?: string | undefined;
}

/** Names of the stores we cannot read, which are no Platform: the stores' own names, the same in every language. */
const OTHER_NAMES: Readonly<Record<string, string>> = { amazonmusic: "Amazon Music", soundcloud: "SoundCloud", bandcamp: "Bandcamp" };
const FIRST_STRONG_ISOLATE = "⁨";
const POP_DIRECTIONAL_ISOLATE = "⁩";
/** A Latin name inside a translated sentence keeps its own order (an Arabic sentence, "Apple Music"). */
const isolated = (text: string) => `${FIRST_STRONG_ISOLATE}${text}${POP_DIRECTIONAL_ISOLATE}`;
const storeName = (store: string): string => OTHER_NAMES[store] ?? platformName(store as MusicStore);

/** The address as a short line: host and path, without the scheme, "www." or tracking. */
export function shortAddress(url: string): string {
  try {
    const parsed = new URL(url);
    const id = parsed.searchParams.get("i") ?? parsed.searchParams.get("v") ?? parsed.searchParams.get("list");
    const key = parsed.searchParams.has("i") ? "i" : parsed.searchParams.has("v") ? "v" : "list";
    return `${parsed.hostname.replace(/^www\./, "")}${parsed.pathname}${id ? `?${key}=${id}` : ""}`;
  } catch {
    return url;
  }
}

/** The one filled link of a block that was made from a pasted release link: offered in the field, never searched unasked. */
function pastedLink(block: Music): string {
  const filled = block.links.filter((link) => link.url.trim() !== "");
  const [only] = filled;
  return filled.length === 1 && only && looksLikeMusicLink(only.url) ? only.url : "";
}

const consoleLink =
  "inline-flex min-h-touch-target items-center gap-2 rounded-sm text-small font-semibold text-link transition-colors duration-micro hover:text-link-hover focus-visible:focus-ring motion-reduce:transition-none";

export default function MusicLookupPanel({ block, onChange, demo, accessToken }: MusicLookupPanelProps) {
  const t = useTranslations("app.musicLookup");
  const tKinds = useTranslations("app.fields.kinds");
  const tTypes = useTranslations("dashboard.types");
  const locale = useLocale();
  const list = (names: readonly string[]) => new Intl.ListFormat(locale, { type: "conjunction" }).format(names.map((name) => isolated(name)));
  const bdi = (chunks: ReactNode) => <bdi>{chunks}</bdi>;
  const plain = (text: string) => isolated(text);

  const client: MusicClient = useMemo(() => (demo ? createSampleMusicClient() : createLiveMusicClient(accessToken)), [demo, accessToken]);
  // The latest draft and callback, for answers that arrive after this render.
  const latest = useRef({ block, onChange });
  useLayoutEffect(() => {
    latest.current = { block, onChange };
  });

  const [availability, setAvailability] = useState<MusicAvailability | "unavailable" | null>(null);
  const [url, setUrl] = useState(() => pastedLink(block));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [result, setResult] = useState<MusicLookupResult | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [useCover, setUseCover] = useState(true);
  const [applied, setApplied] = useState<{ before: Music; added: number } | null>(null);
  const [status, setStatus] = useState("");
  const asked = useRef(0);
  const undoButton = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    void client.availability().then((answer) => {
      if (!live) return;
      if (answer.ok) setAvailability(answer.value);
      else if (answer.error === "unavailable") setAvailability("unavailable");
      // Another refusal (signed out, offline) leaves the field: a search then says what is wrong.
    });
    return () => {
      live = false;
      asked.current += 1;
    };
  }, [client]);

  useEffect(() => {
    if (applied) undoButton.current?.focus();
  }, [applied]);

  const ready = availability !== null && availability !== "unavailable" ? availability : null;
  const searchedNames = ready ? ready.stores.filter((entry) => entry.state === "on").map((entry) => storeName(entry.store)) : [];
  const offNames = ready ? ready.stores.filter((entry) => entry.state === "off").map((entry) => storeName(entry.store)) : [];
  const sourceNames = ready ? ready.sources.map(storeName) : ["Spotify", "Apple Music", "Deezer"];
  const sample = demo || ready?.sample === true;
  const placeholder = tTypes("music");

  const problemText = (refusal: Problem): string => {
    const store = refusal.store ? plain(storeName(refusal.store)) : "";
    const sources = list(sourceNames);
    switch (refusal.error) {
      case "unsupportedLink":
        return refusal.store ? t.markup("errors.unsupportedStore", { store, sources, bdi: plain }) : t.markup("errors.unsupportedLink", { sources, bdi: plain });
      case "sourceOff":
        return t.markup("errors.sourceOff", { store, sources, bdi: plain });
      case "needArtist":
      case "failed":
        return refusal.store ? t.markup(`errors.${refusal.error}`, { store, bdi: plain }) : t.markup("errors.unavailable", { bdi: plain });
      case "notFound":
        return sample || !refusal.store ? t("errors.notFoundSample") : t.markup("errors.notFound", { store, bdi: plain });
      case "invalid":
      case "shortLink":
      case "notRelease":
      case "unavailable":
      case "rateLimited":
      case "unauthorized":
      case "offline":
        return t.markup(`errors.${refusal.error}`, { bdi: plain });
    }
  };

  const search = async (value: string) => {
    const link = value.trim();
    setApplied(null);
    if (link === "") {
      setProblem({ error: "invalid" });
      return;
    }
    const seq = ++asked.current;
    setBusy(true);
    setProblem(null);
    setResult(null);
    setStatus(t.markup("searching", { stores: list(searchedNames.length > 0 ? searchedNames : sourceNames), bdi: plain }));
    const answer = await client.lookup(link, latest.current.block.artist);
    if (seq !== asked.current) return;
    setBusy(false);
    if (!answer.ok) {
      setProblem(answer);
      setStatus("");
      return;
    }
    const found = answer.value;
    setResult(found);
    setUseCover(true);
    // Code matches and the pasted link are ticked (as many as the block has room for); a name match waits for the
    // creator's own check.
    const current = latest.current.block;
    const room = MAX_LINKS - current.links.filter((link) => link.url.trim() !== "").length;
    const sure = addable(current, found.suggestions).filter((entry) => entry.confidence === "high");
    setChosen(new Set(sure.slice(0, Math.max(0, room)).map((entry) => entry.url)));
    setStatus(t("resultsCount", { count: found.suggestions.filter((entry) => entry.how !== "link").length }));
  };

  const others = result ? result.suggestions : [];
  const open = result ? addable(block, result.suggestions) : [];
  const roomLeft = MAX_LINKS - block.links.filter((link) => link.url.trim() !== "").length;
  const ticked = open.filter((entry) => chosen.has(entry.url)).slice(0, Math.max(0, roomLeft));
  const fills: Filled[] = result ? fillable(block, result, placeholder) : [];
  // Only a picture our optimizer re-serves (the server keeps no other): never drawn from the store's own host.
  const coverOffered = fills.includes("cover") && result?.release.cover !== undefined && isProxiedImage(result.release.cover);
  const fieldFills = fills.filter((entry) => entry !== "cover");
  const canAdd = ticked.length > 0 || fieldFills.length > 0 || (coverOffered && useCover);

  const add = () => {
    if (!result) return;
    const before = latest.current.block;
    const done = applyLookup(before, result, { urls: new Set(ticked.map((entry) => entry.url)), cover: coverOffered && useCover }, placeholder);
    latest.current.onChange(done.block);
    setApplied({ before, added: done.added.length });
    setStatus(t("added", { count: done.added.length }));
  };

  const undo = () => {
    if (!applied) return;
    latest.current.onChange(applied.before);
    setApplied(null);
    setStatus(t("undone"));
    field.current?.focus();
  };

  /** A row for the Anghami link under "Listen on", for the creator to paste into (Anghami is never searched). */
  const addAnghami = () => {
    const current = latest.current.block;
    if (current.links.some((link) => link.platform === "anghami") || current.links.length >= MAX_LINKS) return;
    latest.current.onChange({ ...current, links: [...current.links, { platform: "anghami", url: "" }] });
  };

  const toggle = (entry: MusicSuggestion) =>
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(entry.url)) next.delete(entry.url);
      else next.add(entry.url);
      return next;
    });

  const retry = problem && (problem.error === "failed" || problem.error === "offline" || problem.error === "rateLimited");
  const notFound = result ? result.stores.filter((entry) => entry.state === "notFound").map((entry) => storeName(entry.store)) : [];
  const off = result ? result.stores.filter((entry) => entry.state === "off").map((entry) => storeName(entry.store)) : [];
  const manual = result?.stores.some((entry) => entry.state === "manual") ?? false;
  const anghamiRow = !block.links.some((link) => link.platform === "anghami") && block.links.length < MAX_LINKS;

  return (
    <fieldset className="grid min-w-0 grid-cols-1 gap-4 rounded-lg border border-line p-4" data-music-lookup="">
      <legend className="sr-only">{t("title")}</legend>
      {/* The legend is read with every field inside; the visible title is the same words. */}
      <div aria-hidden className="flex flex-wrap items-center gap-2">
        <Icon icon={icons.music} size="sm" />
        <span className="text-body font-semibold">{t("title")}</span>
        {sample ? <Badge size="sm">{t("sample")}</Badge> : null}
      </div>
      <p className="text-small font-regular text-fg-secondary">{t.rich("lead", { bdi })}</p>

      {availability === "unavailable" ? (
        <p className="flex items-start gap-2 text-small font-regular text-fg">
          <Icon icon={icons.info} size="sm" className="mt-0.5 shrink-0" />
          <span>{t.rich("errors.unavailable", { bdi })}</span>
        </p>
      ) : (
        <>
          <div role="search" aria-label={t("field")} className="grid min-w-0 grid-cols-1 gap-2">
            <TextField
              ref={field}
              label={t("field")}
              hint={t.rich("fieldHint", { sources: list(sourceNames), bdi })}
              error={problem ? problemText(problem) : undefined}
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              onPaste={(event) => {
                const pasted = event.clipboardData.getData("text").trim();
                if (!looksLikeMusicLink(pasted)) return;
                // A recognised release link: it replaces the field and is searched at once.
                event.preventDefault();
                setUrl(pasted);
                void search(pasted);
              }}
              onKeyDown={(event) => {
                // Enter searches instead of saving the sheet; not while an input method is composing.
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.stopPropagation();
                  void search(url);
                }
              }}
              type="url"
              inputMode="url"
              enterKeyHint="search"
              autoComplete="off"
              spellCheck={false}
              maxLength={2048}
              ltr
              icon={icons.link}
              aria-busy={busy || undefined}
              variant="outline"
              size="auto"
              live
              className="min-w-0"
            />
            <Button variant="primary" size="md" icon={icons.search} loading={busy} className="justify-self-start" onClick={() => void search(url)}>
              {t("find")}
            </Button>
          </div>

          {sample ? (
            <div className="grid grid-cols-1 gap-2">
              <p className="text-small font-regular text-fg-secondary">{t("sampleNote")}</p>
              <div className="flex flex-wrap gap-2">
                {[
                  // Rich: a Latin word in a sample's name (Arabic "<bdi>EP</bdi>") keeps its own direction.
                  { label: t.rich("sampleSong", { bdi }), link: SAMPLE_SONG_URL },
                  { label: t.rich("sampleEp", { bdi }), link: SAMPLE_EP_URL },
                ].map((entry) => (
                  <Button
                    key={entry.link}
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setUrl(entry.link);
                      void search(entry.link);
                    }}
                  >
                    {t("trySample")}: {entry.label}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}

          {ready && !sample ? (
            <p className="text-small font-regular text-fg-secondary">
              {searchedNames.length > 0 ? t.rich("searched", { stores: list(searchedNames), bdi }) : null}
              {offNames.length > 0 ? <> {t.rich("offStores", { stores: list(offNames), bdi })}</> : null}
            </p>
          ) : null}
        </>
      )}

      {/* Searching, what came back, what was added: read out politely, once each. */}
      <p role="status" aria-live="polite" className="sr-only">
        {status}
      </p>

      {retry ? (
        <Button variant="secondary" size="sm" icon={icons.refresh} className="justify-self-start" onClick={() => void search(url)}>
          {t("retry")}
        </Button>
      ) : null}

      {result ? (
        <div className="grid min-w-0 grid-cols-1 gap-4">
          <div className="grid min-w-0 gap-1">
            <p className="min-w-0 break-words text-body font-semibold">
              <bdi dir="auto">{result.release.title}</bdi>
              {result.release.artist ? (
                <>
                  {" · "}
                  <bdi dir="auto">{result.release.artist}</bdi>
                </>
              ) : null}
            </p>
            <p className="text-small font-regular text-fg-secondary">
              {tKinds(result.release.kind)}
              {result.release.releaseDate ? (
                <>
                  {" · "}
                  <span dir="ltr" className="tabular-nums">
                    {result.release.releaseDate}
                  </span>
                </>
              ) : null}
            </p>
            <p className="text-small font-regular text-fg-secondary">{t("resultsCount", { count: others.filter((entry) => entry.how !== "link").length })}</p>
            {result.release.byName ? (
              <p className="flex items-start gap-2 text-small font-regular text-fg">
                <Icon icon={icons.warning} size="sm" className="mt-0.5 shrink-0" />
                <span>{t("byName")}</span>
              </p>
            ) : null}
          </div>

          {others.length > 0 ? (
            <fieldset className="grid min-w-0 grid-cols-1 gap-2">
              <legend className="mb-2 text-small font-semibold text-fg-secondary">{t("listLabel")}</legend>
              {/* Safari (VoiceOver) drops the list semantics of a <ul> without bullets unless the role is set. */}
              {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- see above */}
              <ul role="list" className="grid min-w-0 grid-cols-1 overflow-hidden rounded-lg border border-line">
                {others.map((entry) => {
                  const present = !open.includes(entry);
                  const full = !present && !chosen.has(entry.url) && ticked.length >= roomLeft;
                  const disabled = present || full;
                  const checked = !present && chosen.has(entry.url) && ticked.includes(entry);
                  const name = storeName(entry.platform);
                  return (
                    <li
                      key={entry.url}
                      className="relative min-w-0 not-first:before:absolute not-first:before:start-16 not-first:before:end-0 not-first:before:top-0 not-first:before:border-t not-first:before:border-line"
                    >
                      <label
                        className={cn(
                          "flex min-h-control-lg min-w-0 items-center gap-3 px-3 py-2 transition-colors duration-micro has-[:focus-visible]:focus-field motion-reduce:transition-none lg:pointer-fine:min-h-touch-target",
                          disabled ? "cursor-not-allowed text-fg-secondary" : "cursor-pointer hover:bg-hover active:bg-pressed",
                        )}
                      >
                        <input type="checkbox" className="sr-only" checked={checked} disabled={disabled} onChange={() => toggle(entry)} />
                        {/* The box: drawn, so it follows the palette (filled when ticked). */}
                        <span
                          aria-hidden
                          className={cn(
                            "grid size-6 shrink-0 place-items-center rounded-sm border-emphasis transition-colors duration-micro motion-reduce:transition-none",
                            checked ? "border-primary bg-primary text-primary-fg" : "border-line-input bg-surface",
                          )}
                        >
                          {checked ? <Icon icon={icons.confirm} size="sm" /> : null}
                        </span>
                        <span className="grid size-control-sm shrink-0 place-items-center rounded-md bg-canvas-muted text-fg">
                          <PlatformGlyph platform={entry.platform} size="sm" />
                        </span>
                        <span className="grid min-w-0 flex-1 gap-0.5">
                          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                            <bdi className="text-body font-medium">{name}</bdi>
                            {entry.how === "link" ? <Badge size="sm">{t("yourLink")}</Badge> : null}
                            {entry.confidence === "check" ? (
                              <Badge size="sm" tone="warning">
                                {t("check")}
                              </Badge>
                            ) : null}
                          </span>
                          <bdi dir="ltr" className="block truncate text-start text-small font-regular text-fg-secondary">
                            {shortAddress(entry.url)}
                          </bdi>
                          {present ? <span className="text-small font-regular text-fg-secondary">{t("already")}</span> : full ? <span className="text-small font-regular text-fg-secondary">{t("full")}</span> : null}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          ) : null}

          {coverOffered && result.release.cover ? (
            <label className="flex min-h-control-lg min-w-0 cursor-pointer items-center gap-3 rounded-lg border border-line px-3 py-2 transition-colors duration-micro hover:bg-hover has-[:focus-visible]:focus-field motion-reduce:transition-none lg:pointer-fine:min-h-touch-target">
              <input type="checkbox" className="sr-only" checked={useCover} onChange={() => setUseCover((current) => !current)} />
              <span
                aria-hidden
                className={cn("grid size-6 shrink-0 place-items-center rounded-sm border-emphasis", useCover ? "border-primary bg-primary text-primary-fg" : "border-line-input bg-surface")}
              >
                {useCover ? <Icon icon={icons.confirm} size="sm" /> : null}
              </span>
              {/* Through our own image optimizer: the browser never asks the store for the picture. */}
              <span className="relative size-control-md shrink-0 overflow-hidden rounded-sm bg-canvas-muted">
                <Image src={result.release.cover} alt="" fill sizes="3rem" className="object-cover" />
              </span>
              <span className="min-w-0 text-body">{t.rich("useCover", { store: storeName(result.release.source), bdi })}</span>
            </label>
          ) : null}

          {fieldFills.length > 0 ? (
            <p className="text-small font-regular text-fg-secondary">{t("fills", { fields: new Intl.ListFormat(locale, { type: "conjunction" }).format(fieldFills.map((entry) => t(`fieldNames.${entry}`))) })}</p>
          ) : null}

          {notFound.length > 0 || off.length > 0 ? (
            <p className="text-small font-regular text-fg-secondary">
              {notFound.length > 0 ? t.rich("notFound", { stores: list(notFound), bdi }) : null}
              {off.length > 0 ? <> {t.rich("offStores", { stores: list(off), bdi })}</> : null}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" size="md" icon={icons.add} disabled={!canAdd} onClick={add}>
              {t("add", { count: ticked.length })}
            </Button>
            {applied ? (
              <Button ref={undoButton} variant="secondary" size="md" icon={icons.undo} onClick={undo}>
                {t("undo")}
              </Button>
            ) : null}
          </div>
          {applied ? <p className="text-small font-regular text-fg">{t("added", { count: applied.added })}</p> : null}
        </div>
      ) : null}

      {manual ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <p className="min-w-0 flex-1 basis-32 text-small font-regular text-fg-secondary">{t.rich("manual", { bdi })}</p>
          {anghamiRow ? (
            <button type="button" className={consoleLink} onClick={addAnghami}>
              <Icon icon={icons.add} size="sm" />
              <span>{t.rich("addManual", { bdi })}</span>
            </button>
          ) : null}
        </div>
      ) : null}
    </fieldset>
  );
}
