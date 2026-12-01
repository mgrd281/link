"use client";

import { useLocale, useTranslations } from "next-intl";
import { createContext, use, useEffect, useId, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";

import { cx } from "./cx";

/**
 * Privacy notice on creator pages. The pages set no cookies and track nothing; the only thing that
 * talks to another company is an embedded player (YouTube), and it loads on tap. The notice says so
 * and lets visitors choose once for all pages: "Always ask" (each video asks before it loads) or
 * "Allow YouTube". It wears the creator's own colors (it is part of their page).
 *
 * It never opens with the page (audit item 49, ADR 0094): it comes once the visitor has scrolled and a
 * click-to-load card is within about a screen of view, without moving in, and a page without such a
 * card never shows it. Until then the card that names YouTube is the moment of choice: a tap on it
 * loads the player. One slim bar at the bottom (audit C-05); the sentence and the choice per category
 * sit behind "Settings", and the footer's "Privacy settings" brings it back. After a choice focus
 * returns where it came from and a status line says what was saved (item 37).
 *
 * The choice is kept in localStorage: storing a consent decision is strictly necessary (TTDSG § 25 (2)).
 *
 * A client island of the page (ADR 0008): its icons are drawn where the page is rendered and passed in
 * (`privacy-notice.tsx`), so the visitor's browser loads no icon kit for it.
 */
type Choice = "media" | "essential";
const KEY = "linkyo.privacy.v1";
const OPEN_EVENT = "linkyo:privacy-open";
const CLOSE_EVENT = "linkyo:privacy-close";
const listeners = new Set<() => void>();

const read = (): Choice | null => {
  try {
    const value = window.localStorage.getItem(KEY);
    return value === "media" || value === "essential" ? value : null;
  } catch {
    return null;
  }
};

function save(choice: Choice) {
  try {
    window.localStorage.setItem(KEY, choice);
  } catch {
    // Private mode without storage: the choice holds for this page view.
  }
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
};

/** "media", "essential", null (not decided yet), or undefined while rendering on the server. */
export function usePrivacyChoice(): Choice | null | undefined {
  return useSyncExternalStore(subscribe, read, () => undefined);
}

/** How many notices are on screen now (a page renders at most one; a dashboard may hold a preview too). */
let onScreen = 0;
const screenListeners = new Set<() => void>();
const subscribeScreen = (listener: () => void) => {
  screenListeners.add(listener);
  return () => {
    screenListeners.delete(listener);
  };
};
function countOnScreen(delta: number) {
  onScreen += delta;
  for (const listener of screenListeners) listener();
}
const anyOnScreen = () => onScreen > 0;
const noneOnServer = () => false;

/**
 * Whether the notice is on screen: not decided yet, or opened again from the footer, and not held
 * back by the owner's preview. For bars that share the bottom of the screen with it (the owner's bar
 * on "View my page"), so they can step aside. `hasProviders`: the page has players at all.
 */
export function usePrivacyNoticeOpen(hasProviders: boolean): boolean {
  const shown = useSyncExternalStore(subscribeScreen, anyOnScreen, noneOnServer);
  return hasProviders && shown;
}

/** Where a card of the page tells the notice it is there (`players.tsx`), and the notice listens. */
interface CardWatcher {
  add: (card: Element) => void;
  remove: (card: Element) => void;
}
const cards = new Set<Element>();
const cardWatchers = new Set<CardWatcher>();

/**
 * A click-to-load card that waits for its first tap (`players.tsx`, while no choice is stored): the
 * notice comes when one of them comes near. Returns the call that takes the card back.
 */
export function registerPlayerCard(card: Element): () => void {
  cards.add(card);
  for (const watcher of cardWatchers) watcher.add(card);
  return () => {
    cards.delete(card);
    for (const watcher of cardWatchers) watcher.remove(card);
  };
}

function watchCards(watcher: CardWatcher): () => void {
  cardWatchers.add(watcher);
  for (const card of cards) watcher.add(card);
  return () => {
    cardWatchers.delete(watcher);
  };
}

/**
 * When the notice is due (audit item 49): once the visitor has scrolled the page and a click-to-load
 * card is within about a screen of view. Never at load, so a page whose first video stands in the first
 * screen asks on the first scroll; never on a page without such a card. Called once.
 */
export function noticeGate(onDue: () => void): { card: (card: unknown, near: boolean) => void; scrolled: () => void } {
  const near = new Set<unknown>();
  let moved = false;
  let due = false;
  const settle = () => {
    if (due || !moved || near.size === 0) return;
    due = true;
    onDue();
  };
  return {
    card: (card, isNear) => {
      if (isNear) near.add(card);
      else near.delete(card);
      settle();
    },
    scrolled: () => {
      moved = true;
      settle();
    },
  };
}

/** Watches the page's cards (a screen above and below the view) and its scrolling; `onNear` once the gate opens. */
function whenPlayerNear(onNear: () => void): () => void {
  const gate = noticeGate(onNear);
  const observer =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver(
          (entries) => {
            for (const entry of entries) gate.card(entry.target, entry.isIntersecting);
          },
          { rootMargin: "100% 0%" },
        )
      : null;
  const onScroll = () => gate.scrolled();
  window.addEventListener("scroll", onScroll, { passive: true });
  // Already scrolled when the page became interactive (a reload half way down): the visitor has moved.
  if (window.scrollY > 0) gate.scrolled();
  const stop = watchCards({
    add: (card) => (observer ? observer.observe(card) : gate.card(card, true)),
    remove: (card) => {
      observer?.unobserve(card);
      gate.card(card, false);
    },
  });
  return () => {
    stop();
    observer?.disconnect();
    window.removeEventListener("scroll", onScroll);
  };
}

/**
 * Where focus goes once a choice closes the notice (audit item 37): back to the element it came from,
 * else to the footer's "Privacy settings", never to the page itself. `scroll`: a keyboard choice, so the
 * element is brought into view; after a pointer the page stays where it is.
 */
export function returnFocus(from: HTMLElement | null, fallback: HTMLElement | null, scroll: boolean): HTMLElement | null {
  for (const target of [from, fallback]) {
    if (!target?.isConnected || target.closest("[data-privacy-notice]")) continue;
    target.focus(scroll ? undefined : { preventScroll: true });
    if (target.ownerDocument.activeElement === target) return target;
  }
  return null;
}

/** Footer link that brings the notice back, so a decision can always be changed. */
export function PrivacySettingsLink({ className }: { className?: string }) {
  const t = useTranslations("creator");
  return (
    <button type="button" data-privacy-settings="" onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))} className={className}>
      {t("privacySettings")}
    </button>
  );
}

/** A switch in the creator's colors (the dashboard's Switch wears Linkyo's colors, not theirs). */
function ThemedSwitch({ checked, onChange, label, disabled = false }: { checked: boolean; onChange?: (checked: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange?.(!checked)}
      className={cx(
        "relative inline-flex h-control-sm w-12 shrink-0 items-center rounded-full p-0.5 transition-colors duration-micro focus-visible:focus-ring disabled:opacity-secondary",
        checked ? "bg-creator-accent" : "bg-creator-line-strong",
      )}
    >
      <span
        aria-hidden
        className={cx(
          "size-6 rounded-full transition-transform duration-micro ease-standard",
          checked ? "translate-x-5 bg-creator-accent-fg rtl:-translate-x-5" : "bg-creator-surface",
        )}
      />
    </button>
  );
}

/**
 * Inside the templates gallery's preview frame (`data-linkyo-preview`) the notice stays away: it would
 * cover the page being shown, and nothing external loads there anyway (each video still asks when
 * tapped). On the page itself, and in any other frame, it shows as always.
 */
const inGalleryPreview = () => window.frameElement?.hasAttribute("data-linkyo-preview") ?? false;
const staysPut = () => () => undefined;
/** Whether this page is shown inside the templates gallery's preview frame (false on the server). */
export const useInGalleryPreview = (): boolean => useSyncExternalStore(staysPut, inGalleryPreview, () => false);

const OwnerPreviewContext = createContext(false);

/**
 * The owner looking at their own page in the dashboard (its phone preview, "View my page"): the page
 * exactly as visitors see it, minus the notice that asks visitors for their choice (audit D-17). The
 * owner is no visitor, and the notice would cover the page they are judging. Their footer link still
 * opens it, so they can see it and make their own choice; visitors keep seeing it as before.
 * `bar`: the owner's floating bar sits at the bottom ("View my page"), so the page ends with room for
 * it: its last line (the footer with that link) can be scrolled clear of the bar, even on a short page.
 */
export function OwnerPreview({ children, bar = false }: { children: ReactNode; bar?: boolean }) {
  return (
    <OwnerPreviewContext value>
      {children}
      {bar ? <div aria-hidden className="h-[calc(var(--spacing-control-md)+var(--spacing-2)+max(var(--spacing-4),env(safe-area-inset-bottom)))]" /> : null}
    </OwnerPreviewContext>
  );
}

/**
 * The settings layer: the sheet on the creator's surface, each category card on the page's own
 * background. The theme engine guarantees the switch's track (line-strong off, accent on) 3:1 against
 * `bg` (WCAG 1.4.11), not against `surface-2`, where it fell to about 2.6:1.
 */
export const SETTINGS_SHEET_BG = "bg-creator-surface";
export const SETTINGS_CARD_BG = "bg-creator-bg";

/**
 * The bar's buttons: one control row, small type on phones so the three controls fit one line; a
 * label that still does not fit (a narrow phone, a wide face) wraps inside its button instead of
 * pushing the bar wider. Touch grows the tap area to the touch target.
 */
const BAR_BUTTON = [
  "relative inline-flex h-control-md min-w-0 items-center justify-center gap-2 rounded-creator-button px-3 text-center text-caption leading-tight font-semibold text-balance",
  "transition-[scale,background-color,color] duration-micro focus-visible:focus-ring active:scale-pressed motion-reduce:active:scale-none",
  "before:absolute before:inset-0",
] as const;
/** Touch grows each button's target by 2 px around it (the bordered one by its border too, below). */
const BAR_TOUCH = "pointer-coarse:before:-inset-0.5";
const BAR_WIDE = "@prose:px-4 @prose:text-small";
export const barButton = cx(...BAR_BUTTON, BAR_TOUCH, BAR_WIDE);
/**
 * "Always ask" and "Allow YouTube" (audit item 49): one look for both, outlined in line-strong (3:1 against
 * the bar's surface, `auditPalette`) with no fill, so neither choice is pushed and neither looks like the
 * page's own filled action (Shop). The border is outside the extension's box, so the extension reaches 3 px.
 */
export const choiceButton = cx(
  ...BAR_BUTTON,
  BAR_WIDE,
  "border border-creator-line-strong text-creator-fg hover:bg-creator-surface-2 pointer-coarse:before:-inset-[calc(var(--spacing-0_5)_+_var(--border-width-hairline))]",
);
export const manageButton = cx(barButton, "me-auto shrink-0 text-creator-fg-muted hover:text-creator-fg @max-prose:w-control-md @max-prose:px-0 @column-wide:me-0");
const sheetButton =
  "min-h-control-lg w-full rounded-creator-button px-4 py-2 text-body font-semibold leading-tight text-balance transition-[scale,background-color] duration-micro focus-visible:focus-ring active:scale-pressed motion-reduce:active:scale-none";
export const saveButton = cx(sheetButton, "bg-creator-accent text-creator-accent-fg");
export const settingsSheet = cx("layer-overlay fixed inset-x-0 bottom-0 max-h-dvh overflow-y-auto overscroll-contain border-t border-creator-line text-creator-fg", SETTINGS_SHEET_BG);
export const settingsCard = cx("flex items-start gap-3 rounded-creator-card p-3", SETTINGS_CARD_BG);
export const noticeBar = cx(
  // It fades in where it stays (audit item 49): no slide; with reduced motion it is simply there.
  "layer-overlay fixed inset-x-0 bottom-0 border-t border-creator-line bg-creator-surface pb-[env(safe-area-inset-bottom)] text-creator-fg motion-safe:animate-fade-in",
  // Above the Linkyo bar while it is shown: its pill, the pill's padding and border, its own padding.
  "transition-[bottom] duration-standard ease-standard motion-reduce:transition-none",
  "[[data-shown]~&]:bottom-[calc(var(--spacing-control-md)+2*var(--spacing-1)+2*var(--border-width-hairline)+max(var(--spacing-3),env(safe-area-inset-bottom)))] [[data-shown]~&]:pb-0",
);

/** The notice's shield, drawn where the page is rendered: in the titles, and on the phone's "Settings" button. */
export interface PrivacyNoticeIcons {
  shield: ReactNode;
  manage: ReactNode;
}

/** A Latin name inside translated words keeps its own direction (in Arabic too). */
const bdi = (chunks: ReactNode) => <bdi>{chunks}</bdi>;

/**
 * One slim bar across the bottom of the page in the creator's own colors (their surface, a hairline
 * on top): on phones the shield (it opens the settings) and the two choices; on wider screens the
 * title, "Settings" and the two choices. Never taller than one control row. It comes only near the
 * page's videos (see the top of this file), so the first screen stays the creator's. "Settings" opens
 * the full sentence and a switch per category; the two choices look alike. Honest copy: no tracking,
 * no cookies. While the Linkyo bar (dock) is shown under it, the bar sits right above it instead of
 * covering it.
 */
export function PrivacyNotice({ providers, icons, canvas = false }: { providers: string[]; icons: PrivacyNoticeIcons; /** A canvas page (ADR 0093): the row lines up with the canvas from layout.work. */ canvas?: boolean | undefined }) {
  const t = useTranslations("creator");
  const locale = useLocale();
  const choice = usePrivacyChoice();
  const previewed = useInGalleryPreview();
  const owner = use(OwnerPreviewContext);
  const [reopened, setReopened] = useState(false);
  const [details, setDetails] = useState(false);
  const [media, setMedia] = useState(false);
  // A click-to-load card has come near (audit item 49); until then a visitor is not asked.
  const [near, setNear] = useState(false);
  // What the status line last said, numbered so the same words are said again after a second choice.
  const [said, setSaid] = useState<{ text: string; count: number } | null>(null);
  const sentenceId = useId();
  const manage = useRef<HTMLButtonElement>(null);
  const settingsTitle = useRef<HTMLParagraphElement>(null);
  const bar = useRef<HTMLElement>(null);
  // Focus follows the visitor between the bar and the settings (the button they pressed is gone).
  const moveFocus = useRef(false);
  // Where focus was before it first entered the notice (item 37): it returns there after a choice.
  const cameFrom = useRef<{ element: HTMLElement | null } | null>(null);

  useEffect(() => {
    const open = () => {
      setReopened(true);
      setDetails(false);
    };
    window.addEventListener(OPEN_EVENT, open);
    return () => window.removeEventListener(OPEN_EVENT, open);
  }, []);

  const waits = !previewed && !owner && choice === null && !near;
  useEffect(() => {
    if (!waits) return;
    return whenPlayerNear(() => setNear(true));
  }, [waits]);

  // Visitors see it near the videos until they decide; the owner's preview only when the footer link asks for it.
  const visible = !previewed && choice !== undefined && (reopened || (choice === null && !owner && near));
  useEffect(() => {
    if (!visible) return;
    countOnScreen(1);
    return () => countOnScreen(-1);
  }, [visible]);
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    (details ? settingsTitle.current : manage.current)?.focus();
  }, [details]);
  // The bar comes while a visitor may be moving through the page with Tab (audit item 35, WCAG 2.4.11): the element
  // they are on is brought clear of it, above the room the page now keeps at its foot (globals.css). Only when the bar
  // covers it: an element further down, out of the window, stays where it is, so the page never jumps away.
  useEffect(() => {
    if (!visible || details) return;
    const focused = document.activeElement;
    const edge = bar.current?.getBoundingClientRect().top;
    if (!(focused instanceof HTMLElement) || focused === document.body || edge === undefined || focused.closest("[data-privacy-notice]")) return;
    const box = focused.getBoundingClientRect();
    if (box.bottom > edge && box.top < window.innerHeight) focused.scrollIntoView({ block: "nearest" });
  }, [visible, details]);
  // The first time focus enters the notice, keep where it came from (the event's related target).
  useEffect(() => {
    if (!visible) return;
    const enter = (event: FocusEvent) => {
      if (cameFrom.current || !(event.target instanceof Element) || !event.target.closest("[data-privacy-notice]")) return;
      const from = event.relatedTarget;
      cameFrom.current = { element: from instanceof HTMLElement && !from.closest("[data-privacy-notice]") ? from : null };
    };
    document.addEventListener("focusin", enter);
    return () => document.removeEventListener("focusin", enter);
  }, [visible]);

  // On the server and while the page hydrates: nothing (the choice is in this browser only).
  if (choice === undefined) return null;
  const list = new Intl.ListFormat(locale, { type: "conjunction" }).format(providers);
  const sentence = t("privacyBody", { providers: list });
  // Said politely once a choice is saved, wherever focus went (the notice itself is gone by then).
  const status = (
    <p role="status" className="sr-only">
      {said ? <span key={said.count}>{said.text}</span> : null}
    </p>
  );
  if (!visible) return <>{status}</>;

  const decide = (next: Choice, event: MouseEvent<HTMLButtonElement>) => {
    // Focus leaves before the notice does: back where it came from, else to the footer's "Privacy settings".
    if (document.activeElement?.closest("[data-privacy-notice]")) {
      returnFocus(cameFrom.current?.element ?? null, document.querySelector<HTMLElement>("[data-privacy-settings]"), event.detail === 0);
    }
    cameFrom.current = null;
    save(next);
    window.dispatchEvent(new Event(CLOSE_EVENT));
    setReopened(false);
    setDetails(false);
    setSaid({ text: next === "media" ? t("privacySavedMedia", { providers: list }) : t("privacySavedEssential"), count: (said?.count ?? 0) + 1 });
  };
  const showDetails = (show: boolean) => {
    if (show) setMedia(choice === "media");
    moveFocus.current = true;
    setDetails(show);
  };

  if (details) {
    return (
      <>
        {status}
        <section aria-label={t("privacyLabel")} data-privacy-notice="settings" className={settingsSheet}>
          <div className="mx-auto grid max-w-creator gap-4 px-5 pt-5 pb-[max(var(--spacing-5),env(safe-area-inset-bottom))]">
            <div className="grid gap-2">
              {/* Not a heading: the notice is no part of the creator's page outline (the region is labelled). */}
              <p
                ref={settingsTitle}
                tabIndex={-1}
                className="flex items-center gap-2 justify-self-start rounded-xs text-h3 font-semibold text-creator-accent-text focus-visible:focus-ring"
              >
                {icons.shield}
                {t("privacySettings")}
              </p>
              <p className="text-small text-pretty text-creator-fg-muted">{sentence}</p>
            </div>
            <ul className="grid gap-2">
              <li className={settingsCard}>
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="text-body font-semibold">{t("privacyNecessary")}</span>
                  <span className="text-small text-creator-fg-muted">{t("privacyNecessaryBody")}</span>
                </span>
                <span className="shrink-0 pt-0.5 text-small font-medium text-creator-fg-muted">{t("privacyAlwaysOn")}</span>
              </li>
              <li className={settingsCard}>
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="text-body font-semibold">{t("privacyMedia")}</span>
                  <span className="text-small text-creator-fg-muted">{t("privacyMediaBody", { providers: list })}</span>
                </span>
                <ThemedSwitch checked={media} onChange={setMedia} label={t("privacyMedia")} />
              </li>
            </ul>
            <div className="grid gap-2">
              <button type="button" onClick={(event) => decide(media ? "media" : "essential", event)} className={saveButton}>
                {t("privacySave")}
              </button>
              <button
                type="button"
                onClick={() => showDetails(false)}
                className="justify-self-center rounded-xs px-2 py-2 text-small text-creator-fg-muted hover:text-creator-fg focus-visible:focus-ring"
              >
                {t("privacyBack")}
              </button>
            </div>
          </div>
        </section>
      </>
    );
  }

  return (
    <>
      {status}
      {/* Room after the footer, so the bar never covers the page's last line. */}
      <div aria-hidden className="h-[calc(var(--spacing-control-lg)+env(safe-area-inset-bottom))]" />
      <section ref={bar} aria-label={t("privacyLabel")} data-privacy-notice="bar" className={noticeBar}>
        <div className={canvas ? "mx-auto flex h-control-lg max-w-work items-center gap-2 px-3 @prose:px-creator-gutter @work:box-content" : "mx-auto flex h-control-lg max-w-work items-center gap-2 px-3 @prose:px-creator-gutter"}>
          <p className="hidden min-w-0 flex-1 items-center gap-2 text-small font-semibold text-creator-accent-text @column-wide:flex">
            {icons.shield}
            <span className="truncate">{t("privacyTitle")}</span>
          </p>
          {/* Phones: the shield alone, named "Settings"; wider screens: the word (with the shield until the title carries it). */}
          <button ref={manage} type="button" onClick={() => showDetails(true)} className={manageButton}>
            {icons.manage}
            <span className="@max-prose:sr-only">{t("privacyManage")}</span>
          </button>
          <button type="button" onClick={(event) => decide("essential", event)} className={choiceButton}>
            {t("privacyEssential")}
          </button>
          <button type="button" onClick={(event) => decide("media", event)} aria-describedby={sentenceId} className={choiceButton}>
            {/* One run of text (the company's name in it), so the label wraps as a whole inside its button. */}
            <span className="min-w-0">{t.rich("privacyAllow", { providers: list, bdi })}</span>
          </button>
        </div>
        {/* The sentence the settings show, read with the allowing choice: which companies load, and when. */}
        <p id={sentenceId} className="sr-only">
          {sentence}
        </p>
      </section>
    </>
  );
}
