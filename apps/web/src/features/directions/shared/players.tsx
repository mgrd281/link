"use client";

import type { VideoPlayback } from "@linkyo/blocks";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { cx } from "./cx";
import { registerPlayerCard, usePrivacyChoice } from "./privacy";
import { loadsPlayer, PREVIEW_SECONDS, providerOf, youtubeEnded, youtubeId, youtubeWatchUrl } from "./providers";

const YOUTUBE_EMBED_ORIGIN = "https://www.youtube-nocookie.com";

/**
 * iPhone, iPad and Safari only let an embedded video start with sound from a tap inside the player.
 * Started muted, it plays on the visitor's first tap on our poster (YouTube shows "unmute").
 */
function startsMuted(): boolean {
  const { userAgent, maxTouchPoints } = window.navigator;
  const ios = /iP(hone|ad|od)/.test(userAgent) || (userAgent.includes("Macintosh") && maxTouchPoints > 1);
  const safari = userAgent.includes("Safari/") && !/(Chrome|Chromium|CriOS|FxiOS|EdgiOS|Edg|OPR|Android)\//.test(userAgent);
  return ios || safari;
}

/**
 * The YouTube player in privacy mode. In preview mode it stops after PREVIEW_SECONDS and tells us
 * (postMessage), so the page can offer to keep watching on YouTube.
 */
function YouTubePlayer({ video, title, preview, className, onEnded }: { video: string; title: string; preview: boolean; className: string; onEnded: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  // It takes the place of the button that started it, and focus goes with it (audit item 37).
  useEffect(() => {
    frame.current?.focus();
  }, []);
  useEffect(() => {
    if (!preview) return;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== YOUTUBE_EMBED_ORIGIN || event.source !== frame.current?.contentWindow) return;
      if (youtubeEnded(event.data)) onEnded();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [preview, onEnded]);
  // Ask the player to report its state (it answers only after a "listening" message).
  const listen = () => frame.current?.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: 1, channel: "widget" }), YOUTUBE_EMBED_ORIGIN);
  const params = `${startsMuted() ? "&mute=1" : ""}${preview ? `&end=${PREVIEW_SECONDS}&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}` : ""}`;
  return (
    <iframe
      ref={frame}
      src={`${YOUTUBE_EMBED_ORIGIN}/embed/${video}?autoplay=1&rel=0&playsinline=1${params}`}
      title={title}
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
      onLoad={preview ? listen : undefined}
      className={className}
    />
  );
}

/**
 * The one player that plays on the page (audit item 23): a module-level store, so starting a player
 * returns every other one to its poster (no two sounds, no stack of players fetching at once).
 */
let playing: string | null = null;
const playingListeners = new Set<() => void>();

/** The player `id` starts: every other player hears it and goes back to its poster. */
export function startPlaying(id: string): void {
  playing = id;
  for (const listener of [...playingListeners]) listener();
}

/** The player `id` is gone (its card left the page): nothing plays any more if it did. */
export function stopPlaying(id: string): void {
  if (playing === id) playing = null;
}

/** The id of the player that plays now, or null. */
export const nowPlaying = (): string | null => playing;

/** Calls `listener` whenever a player starts. */
export function onPlayingChange(listener: () => void): () => void {
  playingListeners.add(listener);
  return () => {
    playingListeners.delete(listener);
  };
}

/** The player's icons, drawn where the page is rendered (`./islands.tsx`). */
export interface ClickToLoadIcons {
  play: ReactNode;
  external: ReactNode;
  shield: ReactNode;
}

/**
 * Each state's classes, the caller's `className` merged in where the page is rendered: the link to the
 * platform, the ended preview, the question before loading, the player, the note once loaded, and the
 * poster button.
 */
export interface ClickToLoadClasses {
  link: string;
  ended: string;
  ask: string;
  /** "Play from YouTube" in the question (its padding follows the card's size). */
  askButton: string;
  /** "Watch on YouTube" under it: a link of the page. */
  askLink: string;
  player: string;
  loaded: string;
  button: string;
}

/** A Latin name inside translated words keeps its own direction (in Arabic too). */
const bdi = (chunks: ReactNode) => <bdi>{chunks}</bdi>;

/**
 * Click-to-load embed (brand privacy promise; leftover 16). Nothing from another company loads before
 * the visitor's own tap, and what a tap does depends on the visitor's choice in the privacy notice:
 *
 * - A YouTube card (the only player a page embeds, in privacy mode) says where the video comes from.
 *   Before any choice, a tap on it loads the player: one action whose name says YouTube. After
 *   "Allow YouTube" a tap plays at once. After "Always ask" the card first turns into a plain panel
 *   with one button, "Play from YouTube", and the link "Watch on YouTube" (audit item 23); only the
 *   button loads it. Starting one player returns every other one to its poster, and focus follows
 *   the visitor into the player, the question and the ended preview (item 37).
 * - A YouTube address that names no video (a channel; an example page's made-up address) loads no
 *   player: the tap says so.
 * - TikTok, Instagram, Vimeo and every other address: no player exists, so the card is a link that
 *   opens the platform and says so; nothing loads on the page.
 */
export function ClickToLoadIsland({
  provider,
  title,
  poster,
  classes,
  icons,
  children,
  compact = false,
  marked = false,
  lead = false,
  tight = false,
  url,
  playback = "inline",
}: {
  provider: string;
  url?: string | undefined;
  playback?: VideoPlayback | undefined;
  title: string;
  poster: ReactNode;
  classes: ClickToLoadClasses;
  icons: ClickToLoadIcons;
  children?: ReactNode;
  compact?: boolean;
  marked?: boolean;
  /**
   * A canvas page's highlighted first video (ADR 0093), always with `compact`: the small card below
   * layout.work, the full card from there (the large play button, the sentence at its foot, the whole
   * question). Only `@work` classes tell them apart, so narrower screens draw the small card's pixels.
   */
  lead?: boolean;
  /** A very small card (ADR 0093): from layout.work the question before loading sits tighter, so it fits a 262 × 147 tile. */
  tight?: boolean;
}) {
  const t = useTranslations("creator");
  const [step, setStep] = useState<"idle" | "ask" | "play">("idle");
  const [ended, setEnded] = useState(false);
  const self = useId();
  const card = useRef<HTMLButtonElement>(null);
  const loadButton = useRef<HTMLButtonElement>(null);
  const continueLink = useRef<HTMLAnchorElement>(null);
  const note = useRef<HTMLDivElement>(null);
  const choice = usePrivacyChoice();
  // Once a visitor has allowed external content, the card no longer needs to say when it loads.
  const allowed = choice === "media";
  const player = loadsPlayer(provider);
  const video = player && url ? youtubeId(url) : null;
  const preview = playback === "preview" && video !== null;
  // While no choice is stored, the poster tells the privacy notice it is there (it comes when a card is near).
  const waiting = choice === null && step === "idle" && !ended;
  useEffect(() => {
    const element = card.current;
    if (!waiting || !element) return;
    return registerPlayerCard(element);
  }, [waiting]);
  // Another player starts: this one goes back to its poster.
  useEffect(() => {
    if (!video) return;
    const stop = onPlayingChange(() => {
      if (nowPlaying() !== self) setStep((current) => (current === "play" ? "idle" : current));
    });
    return () => {
      stop();
      stopPlaying(self);
    };
  }, [self, video]);
  // Focus follows the visitor (item 37): to the question's button, to the note that no player loads, and,
  // when the preview ends while the player had focus, to "Keep watching" (the player is gone).
  useEffect(() => {
    if (step === "ask") loadButton.current?.focus();
    if (step === "play" && !video) note.current?.focus();
  }, [step, video]);
  useEffect(() => {
    if (!ended) return;
    const active = document.activeElement;
    if (active === null || active === document.body) continueLink.current?.focus();
  }, [ended]);
  const play = () => {
    setStep("play");
    if (video) startPlaying(self);
  };
  const playButton = (
    <span className="absolute inset-0 grid place-items-center" aria-hidden>
      <span
        className={cx(
          "grid place-items-center rounded-full bg-creator-accent text-creator-accent-fg",
          "transition-[scale] duration-standard ease-standard group-hover/video:scale-lift motion-reduce:transition-none",
          compact ? (lead ? "size-control-md @work:size-control-xl" : "size-control-md") : "size-control-xl",
        )}
      >
        {icons.play}
      </span>
    </span>
  );

  // Opens on the platform: a plain link, nothing loads on the page. A video set to open there, and
  // every card of a company whose player is never embedded.
  if (url && (playback === "external" || !player)) {
    // Named after the company only when the address is really theirs (an example's made-up address is not).
    const theirs = providerOf(url) === provider;
    return (
      <a href={video ? youtubeWatchUrl(video) : url} target="_blank" rel="noopener" className={classes.link}>
        <span className="sr-only">{theirs ? t("watchOn", { title, provider }) : t("openTitle", { title })}</span>
        {poster}
        {playButton}
        <span className="absolute inset-x-3 bottom-3 flex items-center justify-between gap-2 text-caption" aria-hidden>
          <span className="inline-flex items-center gap-1 rounded-full bg-creator-glass px-2 py-1 text-creator-fg backdrop-blur-glass">
            {theirs ? t.rich("opensOn", { provider, bdi }) : t("opensLink")}
            {icons.external}
          </span>
          {compact ? (lead ? <span className="hidden @work:contents">{children}</span> : null) : children}
        </span>
        {compact ? (lead ? <span aria-hidden className="absolute end-2 bottom-2 @work:hidden">{children}</span> : children) : null}
      </a>
    );
  }

  // The preview has played: keep watching on the platform, from where it stopped.
  if (ended && video) {
    return (
      <div className={classes.ended}>
        <span aria-hidden className="absolute inset-0 opacity-secondary">
          {poster}
        </span>
        <span aria-hidden className="absolute inset-0 bg-creator-bg opacity-secondary" />
        <div className="relative grid place-content-center justify-items-center gap-3 p-4 text-center" role="status">
          <p className="text-small font-semibold text-creator-fg">{t("previewEnded")}</p>
          <a
            ref={continueLink}
            href={youtubeWatchUrl(video, PREVIEW_SECONDS)}
            target="_blank"
            rel="noopener"
            className="inline-flex h-control-md items-center gap-2 rounded-full bg-creator-accent px-4 text-small font-semibold text-creator-accent-fg focus-visible:focus-ring"
          >
            {t("continueOn", { provider })}
            {icons.external}
          </a>
        </div>
      </div>
    );
  }

  if (step === "play" && video) return <YouTubePlayer video={video} title={title} preview={preview} className={classes.player} onEnded={() => setEnded(true)} />;
  if (step === "play") {
    return (
      <div ref={note} tabIndex={-1} className={classes.loaded} role="status">
        {icons.shield}
        <p className="max-w-prose">{t.rich("noVideo", { provider, bdi })}</p>
      </div>
    );
  }

  // "Always ask" was chosen: before anything loads from the company, the card turns into a plain panel
  // in the creator's surface (no picture under the words, so they read at any width) with one button that
  // says where it plays from, and the platform's own page under it at every width (audit item 23).
  if (step === "ask" && video) {
    return (
      <div className={classes.ask} data-video-ask="">
        <div
          role="group"
          aria-label={title}
          className={cx("grid place-content-center justify-items-center gap-2 text-center", compact ? "p-2" : "p-4", lead && "@work:p-4", tight && "@work:gap-1")}
        >
          {compact && !lead ? null : <p className={cx("max-w-prose text-caption text-creator-fg-muted", lead && "hidden @work:block")}>{t.rich("askBody", { provider, bdi })}</p>}
          {/* Its classes come joined from the server (`./islands.tsx`): the padding follows the card's size. */}
          <button ref={loadButton} type="button" onClick={play} className={classes.askButton}>
            {/* One run of text, so the words wrap together inside the button. */}
            <span className="min-w-0">{t.rich("askPlay", { provider, bdi })}</span>
          </button>
          <a
            href={youtubeWatchUrl(video)}
            target="_blank"
            rel="noopener"
            className={classes.askLink}
          >
            <span className="min-w-0 wrap-anywhere">{t.rich("askOpen", { provider, bdi })}</span>
            {icons.external}
          </a>
        </div>
      </div>
    );
  }

  const fromChip = <span className="rounded-full bg-creator-glass px-2 py-1 text-creator-fg backdrop-blur-glass">{t.rich("loadsFrom", { provider, bdi })}</span>;
  return (
    <button ref={card} type="button" onClick={() => (choice === "essential" && video ? setStep("ask") : play())} className={classes.button}>
      <span className="sr-only">{t(preview ? "playPreview" : "playVideo", { title, provider, seconds: PREVIEW_SECONDS })}</span>
      {poster}
      {playButton}
      {preview ? (
        <span aria-hidden className="absolute start-3 top-3 rounded-full bg-creator-glass px-2 py-1 text-caption font-semibold text-creator-fg backdrop-blur-glass">
          {t("previewChip", { seconds: PREVIEW_SECONDS })}
        </span>
      ) : null}
      {/* A small card has no room for the sentence below: a chip at its foot names the company, where a
          caller that names it itself (`marked`: the Shorts mark, "YouTube · 8:05") draws its own. */}
      {compact && !marked ? (
        <span
          aria-hidden
          className={cx("absolute end-2 bottom-2 rounded-full bg-creator-glass px-2 py-0.5 text-caption font-semibold text-creator-fg backdrop-blur-glass", lead && "@work:hidden")}
        >
          <bdi>{provider}</bdi>
        </span>
      ) : null}
      {/* A lead (canvas page) is the small card below layout.work and the full card from there. */}
      {!compact || lead ? (
        <span className={cx("absolute inset-x-3 bottom-3", lead ? "hidden @work:flex" : "flex", "items-center justify-between gap-2 text-caption")}>
          {allowed ? <span /> : fromChip}
          {children}
        </span>
      ) : null}
      {compact ? (lead ? <span aria-hidden className="absolute end-2 bottom-2 @work:hidden">{children}</span> : children) : null}
    </button>
  );
}

/** The newsletter form's icons, drawn where the page is rendered (`./islands.tsx`). */
export interface NewsletterIcons {
  email: ReactNode;
  submit: ReactNode;
  /** An answer that asks the visitor to change something or try later. */
  problem: ReactNode;
}

/** The newsletter form's longer class lists, joined where the page is rendered (`./islands.tsx`, ADR 0008). */
export interface NewsletterClasses {
  /** The field and the button: stacked on phones, side by side on wide screens. */
  row: string;
  field: string;
  input: string;
  submit: string;
  /** An answer that keeps the form (a wrong address, a full list, try later). */
  problem: string;
}

/**
 * The form's and the field's fixed attributes, set where the page is rendered (`./islands.tsx`, ADR 0008): the plain
 * form's target, and the field's kind. Only a real form's field has a name, so a sample carries no address.
 */
export interface NewsletterAttributes {
  form: { method: "post"; action: string; "data-fan-form": "" } | { method: "dialog" };
  input: { name?: "email"; type: "email"; required: true; maxLength: number; autoComplete: "email"; inputMode: "email"; dir: "ltr" };
}

/** The answers that keep a real form, with their words; drawn on the server, so no message travels with the page. */
export type NewsletterProblems = Record<"invalid" | "full" | "busy" | "limited" | "unavailable" | "failed", string>;

/** A real sign-up form (a creator page whose fan list is on, ADR 0122): its answers, drawn on the server. */
export interface NewsletterFan {
  /** What replaces the form once an e-mail is on its way. */
  sent: ReactNode;
  problems: NewsletterProblems;
}

/**
 * Newsletter sign-up: one field, one button in the creator's accent, a line underneath. Stacks on phones (a
 * thumb-wide button), sits side by side on wide screens. A real one is a plain HTML form first (ADR 0122): it works without
 * JavaScript, posting to POST /api/fans/subscribe, which answers with a calm page. Everything but the field, the
 * button and the answer's state is drawn on the server (`./islands.tsx`): the form's and the field's fixed attributes,
 * the hidden fields, the line underneath and the answers, so the island stays small (ADR 0008).
 *
 * - Real (`fan`, a creator page whose fan list is on): with JavaScript the form posts the same fields as JSON and
 *   answers in place. That code (`./fan-submit.ts`) is not part of the page: the island loads it when the field is
 *   first focused, or at the latest on submit. The address goes to our own route only, no cookie, nothing kept in the
 *   browser.
 * - Sample (no `fan`: examples, the owner's preview, samples): nothing is sent. `method="dialog"` (`attributes`) makes
 *   the plain form do nothing, so what was typed stays (ADR 0130, item 10), and the field has no name; with JavaScript
 *   no request leaves the page and the form says that nothing was sent or kept (`example`).
 */
export function NewsletterFormIsland({
  icons,
  classes,
  attributes,
  label,
  fields,
  note,
  example,
  fan,
}: {
  icons: NewsletterIcons;
  classes: NewsletterClasses;
  attributes: NewsletterAttributes;
  /** The button's words (the block's own, or "Subscribe"). */
  label: string;
  /** A real form's hidden fields: the page, the block, the trap field, the language and the way back. None on a sample. */
  fields: ReactNode;
  /** The line under the field: the promise, or a real form's consent sentence with its privacy link. */
  note: ReactNode;
  /** What a sample says once submitted: nothing was sent or kept. */
  example: ReactNode;
  fan?: NewsletterFan | null | undefined;
}) {
  const t = useTranslations("creator");
  const id = useId();
  // "" (idle), "example" (a sample was submitted), "sending", "sent", or the problem a real sign-up answered.
  const [state, setState] = useState("");
  if (state === "example") return example;
  if (fan && state === "sent") return fan.sent;
  const problem = fan?.problems[state as keyof NewsletterProblems];
  const load = () => import("./fan-submit");
  return (
    <form
      {...attributes.form}
      onSubmit={(event) => {
        event.preventDefault();
        // Sample: nothing is sent. The browser has checked the address, the page says what happens to it.
        if (!fan) {
          setState("example");
          return;
        }
        if (state === "sending") return;
        setState("sending");
        const form = event.currentTarget;
        load()
          .then((module) => module.sendSignUp(form))
          .then(setState, () => setState("failed"));
      }}
      className="grid grid-cols-1 gap-3"
    >
      {fields}
      <div className={classes.row}>
        <label htmlFor={id} className={classes.field}>
          {icons.email}
          <span className="sr-only">{t("emailLabel")}</span>
          <input
            id={id}
            {...attributes.input}
            placeholder={t("emailPlaceholder")}
            // The sending code comes with the first focus, before the address is typed.
            onFocus={
              fan
                ? () => {
                    void load();
                  }
                : undefined
            }
            aria-invalid={state === "invalid" || undefined}
            aria-describedby={problem ? `${id}-problem` : undefined}
            className={classes.input}
          />
        </label>
        <button type="submit" className={classes.submit} aria-disabled={state === "sending" || undefined}>
          {label}
          {icons.submit}
        </button>
      </div>
      {problem ? (
        <p id={`${id}-problem`} role="alert" className={classes.problem}>
          {icons.problem}
          {problem}
        </p>
      ) : null}
      {note}
    </form>
  );
}
