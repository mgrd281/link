"use client";

import type { Page } from "@linkyo/blocks";
import type { CreatorThemeConfig } from "@linkyo/tokens/creator";
import { usePathname } from "next/navigation";
import { useFormatter, useLocale } from "next-intl";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { accountStore, useAccount, useSignedIn } from "@/features/account/store";
import type { PublishResult } from "@/features/account/types";
import { refreshPublicPage } from "@/features/creator/refresh";
import { hasUnpublished, hiddenReleased, MANUAL_FOR_NEW_ACCOUNTS, shownPage } from "@/features/publishing/release";
import { manualPublishingEnabled } from "@/lib/flags";

import { kitRefresher } from "../media-kit/use-kit-refresh";
import { useSite } from "../site-context";
import { browserTimeZone, publishedDateOptions } from "./dates";
import { PublishSheetLazy } from "./publish-sheet-lazy";

/*
 * Manual publishing in the dashboard (ADR 0098). One provider, inside the creator's own SiteProvider, holds what the
 * controls show and does what they ask: the shell's buttons, the publish sheet, Settings › Veröffentlichen and "View my
 * page" all read `usePublishing()`. The team area's EditorProvider for prepared pages has none, so no publishing
 * control can appear in /admin.
 *
 * Everything shown comes from the store's snapshot: `unpublished` turns true once autosave has handed a change to the
 * store, and false once a publish or a saved discard reached it. What a publish, a discard and a switch do, with
 * their toasts, is in actions.ts, which only the lazy sheet, Home's lazy offer and Settings' switch import: the
 * provider, part of the dashboard's first load, keeps only what they share (`ops`).
 */

/** What actions.ts shares with the provider (ADR 0098). Stable for the provider's life. */
export interface PublishingOps {
  /** Starts the one publishing operation at a time: false while another is on its way. `end` finishes it. */
  begin: () => boolean;
  end: () => void;
  /** What is true when it is asked (a toast's action may run much later, maybe on another screen). */
  now: () => { available: boolean; manual: boolean };
  /** Closes the publish sheet. */
  closeSheet: () => void;
}

export interface Publishing {
  /** The feature works here: the build has it, and the database answered (no PGRST200 fallback). */
  available: boolean;
  /** Manual publishing is on (a release exists). */
  manual: boolean;
  /** The saved working copy differs in content from what visitors see (hasUnpublished on the store snapshot). */
  unpublished: boolean;
  /** When the release was taken (ISO), null while off. */
  publishedAt: string | null;
  /** A publish, discard or switch is on its way. */
  busy: boolean;
  /** Opens the publish sheet. */
  openSheet: () => void;
  /** Asks first (ConfirmDialog); the yes replaces the working copy with what visitors see (actions.ts, one undo step). */
  discard: () => void;
  /** New accounts at the end of the welcome flow (D1): waits for pending link details, then switches on silently. */
  startByDefault: () => void;
  /**
   * The welcome flow's last step (its done step's buttons): when `startByDefault()` switched the mode on while the page
   * was made, the link details that came in after that (the done step cannot edit the page) are published once,
   * silently, so visitors get the page the flow finished. Does nothing for any other account.
   */
  finishDefault: () => void;
  /** The page and theme visitors see now (`shownPage`), for the Live view. Null while off. */
  live: { page: Page; theme: CreatorThemeConfig } | null;
  /** For actions.ts (publish, discard, switch). */
  ops: PublishingOps;
}

/** The discard question, which lives in the publish sheet's chunk (publish-sheet.tsx; its yes is actions.ts). */
export interface DiscardQuestion {
  /** The question is open. */
  asking: boolean;
  setAsking: (open: boolean) => void;
}

const PublishingContext = createContext<Publishing | null>(null);
const DiscardContext = createContext<DiscardQuestion | null>(null);

/** Null outside the creator's own SiteProvider (the team area, the website). */
export function usePublishing(): Publishing | null {
  return useContext(PublishingContext);
}

/** The publish sheet's discard question (null outside the provider). */
export function useDiscardQuestion(): DiscardQuestion | null {
  return useContext(DiscardContext);
}

/** "2. Dez. 2026, 09:05" in the browser's own time zone, with Latin digits in Arabic; "" while off. */
export function usePublishedDate(publishedAt: string | null): string {
  const format = useFormatter();
  const locale = useLocale();
  return publishedAt ? format.dateTime(new Date(publishedAt), publishedDateOptions(browserTimeZone(), locale)) : "";
}

/**
 * Where focus goes once a publish or a discard took away the control that had it: on "View my page" the strip's
 * checked segment (`data-publish-return`), in the shell the screen's title.
 */
export function publishReturnTarget(): HTMLElement | null {
  return document.querySelector<HTMLElement>("[data-publish-return] [data-state=on], main h1[tabindex='-1']");
}

/**
 * A ref for a control that exists only while there is something to publish (the bar's and the toolbar's buttons,
 * the panel, the save status). When it leaves the page while it has focus, because the changes were published or
 * discarded here or elsewhere, focus moves on to `publishReturnTarget()` instead of falling to the page itself.
 * React calls the cleanup before the element leaves the document, so it can still tell whether it had focus.
 */
export function handOffFocus(node: HTMLElement | null): (() => void) | undefined {
  if (!node) return undefined;
  return () => {
    if (document.activeElement !== node) return;
    queueMicrotask(() => {
      const now = document.activeElement;
      if (now && now !== document.body && now.isConnected) return;
      publishReturnTarget()?.focus({ preventScroll: true });
    });
  };
}

/**
 * Hide wins at once, also in the cache (ADR 0098): a published block switched off in the working copy is gone for
 * visitors without a publish, so once that change is saved the cached public page is dropped. The same refresher as
 * the media kit's switch (`kitRefresher`), keyed by the released blocks the working copy hides. Demo accounts send
 * nothing. Mounted once, in PublishingProvider.
 */
export function useHideRefresh(): void {
  const { save } = useSite();
  const { site } = useSignedIn();
  const key = hiddenReleased(site).join(" ");
  const refresher = useRef<ReturnType<typeof kitRefresher> | null>(null);
  useEffect(() => {
    refresher.current ??= kitRefresher(key, { demo: accountStore.demo, send: () => void refreshPublicPage("") });
    refresher.current(save === "saved", key);
  }, [save, key]);
}

const failed = (): PublishResult => ({ ok: false, error: "serverError" });

export function PublishingProvider({ children }: { children: ReactNode }) {
  // Next's own path, not the localized one of @/i18n/navigation: this provider is part of every module that renders
  // the editor (site-context), and those load in Node for their unit tests, where next-intl's navigation cannot. The
  // path only has to change.
  const pathname = usePathname();
  const snapshot = useAccount();
  const { flush, whenEnriched } = useSite();
  useHideRefresh();

  const site = snapshot.status === "signedIn" ? snapshot.site : null;
  const available = manualPublishingEnabled && snapshot.status === "signedIn" && snapshot.publishing !== "unavailable";
  const release = available ? site?.release : undefined;
  const manual = release !== undefined;
  const unpublished = manual && site !== null && hasUnpublished(site);
  const publishedAt = release?.publishedAt ?? null;
  const page = site?.page;
  const live = useMemo(() => (page && release ? { page: shownPage(page, release), theme: release.theme } : null), [page, release]);

  // What the callbacks read when they run (a toast's action runs later, maybe on another screen).
  const now = useRef({ available, manual });
  useEffect(() => {
    now.current = { available, manual };
  }, [available, manual]);

  // One thing at a time: a publish, a discard or a switch. The ref answers before the next render does.
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const begin = useCallback(() => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    return true;
  }, []);
  const end = useCallback(() => {
    running.current = false;
    setBusy(false);
  }, []);

  const [sheet, setSheet] = useState(false);
  const [asking, setAsking] = useState(false);
  // Moving to another screen (the sheet's "Vorschau ansehen", Back, any link) closes the sheet and its question.
  const [shownPath, setShownPath] = useState(pathname);
  if (shownPath !== pathname) {
    setShownPath(pathname);
    setSheet(false);
    setAsking(false);
  }
  const ops = useMemo<PublishingOps>(() => ({ begin, end, now: () => now.current, closeSheet: () => setSheet(false) }), [begin, end]);

  // The welcome flow's default (ADR 0098, D1), in two steps. `startByDefault()` when the page is made (and again from
  // the done step's buttons, a no-op then): the release is taken once the link details are in, at most ENRICH_WAIT_MS
  // after they were asked for. `finishDefault()` from the done step's buttons: details that came later are published
  // then, once. Only for a switch-on this provider made ("on"), never for an account that had the mode before.
  const byDefault = useRef<"no" | "starting" | "on">("no");
  const finishAsked = useRef(false);
  const publishLateDetails = useCallback(async () => {
    await whenEnriched();
    flush();
    const latest = accountStore.getSnapshot();
    if (latest.status !== "signedIn" || !latest.site.release || !hasUnpublished(latest.site)) return;
    await accountStore.publish().catch(failed);
  }, [flush, whenEnriched]);

  const startByDefault = useCallback(() => {
    // Busy from the start: Home, which the flow opens next, must not offer the switch that is about to be on.
    if (!MANUAL_FOR_NEW_ACCOUNTS || !now.current.available || now.current.manual || !begin()) return;
    byDefault.current = "starting";
    void (async () => {
      // The details the welcome flow is still fetching first (at most ENRICH_WAIT_MS), then the editor's waiting
      // change, so visitors keep the page as it was finished. No toast; a failure leaves the account off, and the
      // Home card offers the switch later.
      try {
        await whenEnriched();
        flush();
        const result = await accountStore.setManualPublishing(true).catch(failed);
        byDefault.current = result.ok ? "on" : "no";
        // The done step was left while this ran: its late details too, before anyone else may publish.
        if (result.ok && finishAsked.current) await publishLateDetails();
      } finally {
        finishAsked.current = false;
        end();
      }
    })();
  }, [begin, end, flush, publishLateDetails, whenEnriched]);

  const finishDefault = useCallback(() => {
    if (byDefault.current === "starting") {
      finishAsked.current = true;
      return;
    }
    if (byDefault.current !== "on" || !begin()) return;
    byDefault.current = "no";
    void publishLateDetails().finally(end);
  }, [begin, end, publishLateDetails]);

  const openSheet = useCallback(() => {
    if (now.current.manual) setSheet(true);
  }, []);

  const discard = useCallback(() => {
    if (now.current.manual && !running.current) setAsking(true);
  }, []);

  const value = useMemo<Publishing>(
    () => ({ available, manual, unpublished, publishedAt, busy, openSheet, discard, startByDefault, finishDefault, live, ops }),
    [available, manual, unpublished, publishedAt, busy, openSheet, discard, startByDefault, finishDefault, live, ops],
  );
  const question = useMemo<DiscardQuestion>(() => ({ asking: asking && manual, setAsking }), [asking, manual]);

  return (
    <PublishingContext.Provider value={value}>
      <DiscardContext.Provider value={question}>
        {children}
        {/* The sheet and its discard question load the first time either opens (ADR 0098, §11). */}
        <PublishSheetLazy open={sheet && manual} onOpenChange={setSheet} asking={question.asking} />
      </DiscardContext.Provider>
    </PublishingContext.Provider>
  );
}
