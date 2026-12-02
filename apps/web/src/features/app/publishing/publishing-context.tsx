"use client";

import type { Page } from "@linkyo/blocks";
import type { CreatorThemeConfig } from "@linkyo/tokens/creator";
import { toast } from "@linkyo/ui";
import { usePathname, useRouter } from "next/navigation";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { accountStore, useAccount, useSignedIn } from "@/features/account/store";
import type { PublishResult } from "@/features/account/types";
import { refreshPublicPage } from "@/features/creator/refresh";
import { discardDoc, hasUnpublished, hiddenReleased, MANUAL_FOR_NEW_ACCOUNTS, shownPage } from "@/features/publishing/release";
import { manualPublishingEnabled } from "@/lib/flags";

import { kitRefresher } from "../media-kit/use-kit-refresh";
import { storeRevision, useSite, withSettings } from "../site-context";
import { browserTimeZone, publishedDateOptions } from "./dates";
import { publishToastKind, type PublishToastKind } from "./outcome";
import { PublishSheetLazy } from "./publish-sheet-lazy";

/*
 * Manual publishing in the dashboard (ADR 0098). One provider, inside the creator's own SiteProvider, holds what the
 * controls show and does what they ask: the shell's buttons, the publish sheet, Settings › Sichtbarkeit and "View my
 * page" all read `usePublishing()`. The team area's EditorProvider for prepared pages has none, so no publishing
 * control can appear in /admin.
 *
 * Everything shown comes from the store's snapshot: `unpublished` turns true once autosave has handed a change to the
 * store, and false once a publish or a saved discard reached it.
 */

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
  publish: () => Promise<void>;
  /** Asks first (ConfirmDialog), then replaces the working copy with what visitors see (one undo step). */
  discard: () => void;
  setManual: (on: boolean) => Promise<void>;
  /** New accounts at the end of the welcome flow (D1): waits for pending link details, then switches on silently. */
  startByDefault: () => void;
  /** The page and theme visitors see now (`shownPage`), for the Live view. Null while off. */
  live: { page: Page; theme: CreatorThemeConfig } | null;
}

/** The discard question, which lives in the publish sheet's chunk (publish-sheet.tsx). */
export interface DiscardQuestion {
  /** The question is open. */
  asking: boolean;
  setAsking: (open: boolean) => void;
  /** The creator said yes: the working copy goes back to what visitors see. */
  confirm: () => void;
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
  return publishedAt ? format.dateTime(new Date(publishedAt), publishedDateOptions(browserTimeZone())) : "";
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
  const t = useTranslations("app");
  // Next's own router and path, not the localized ones of @/i18n/navigation: this provider is part of every module
  // that renders the editor (site-context), and those load in Node for their unit tests, where next-intl's
  // navigation cannot. The path only has to change; the address carries the language itself (localePrefix "always").
  const router = useRouter();
  const pathname = usePathname();
  const locale = useLocale();
  const snapshot = useAccount();
  const { dispatch, flush, latest, whenEnriched } = useSite();
  useHideRefresh();

  const site = snapshot.status === "signedIn" ? snapshot.site : null;
  const available = manualPublishingEnabled && snapshot.status === "signedIn" && snapshot.publishing !== "unavailable";
  const release = available ? site?.release : undefined;
  const manual = release !== undefined;
  const unpublished = manual && site !== null && hasUnpublished(site);
  const publishedAt = release?.publishedAt ?? null;
  const page = site?.page;
  const live = useMemo(() => (page && release ? { page: shownPage(page, release), theme: release.theme } : null), [page, release]);

  // What the callbacks below read when they run (a toast's action runs later, maybe on another screen).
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

  /** The toast a publish, a discard or a switch ends with (spec §3.3). `retry` backs "Erneut versuchen". */
  const show = useCallback(
    (kind: PublishToastKind, retry?: () => void) => {
      switch (kind) {
        case "published":
          toast({
            title: t("publishing.toast.published.title"),
            description: t("publishing.toast.published.body"),
            tone: "success",
            action: { label: t("publishing.toast.published.view"), onAction: () => router.push(`/${locale}/app/preview?show=live`) },
          });
          return;
        case "stale":
          toast({ title: t("publishing.toast.stale.title"), description: t("publishing.toast.stale.body"), tone: "danger" });
          return;
        case "notManual":
          toast({ title: t("publishing.toast.notManual.title"), description: t("publishing.toast.notManual.body") });
          return;
        case "suspended":
          toast({ title: t("publishing.toast.suspended"), tone: "danger" });
          return;
        case "unavailable":
          toast({ title: t("publishing.toast.unavailable"), tone: "danger" });
          return;
        case "tooMany":
          toast({ title: t("publishing.toast.failed.title"), description: t("publishing.toast.tooMany"), tone: "danger" });
          return;
        case "failed":
          toast({
            title: t("publishing.toast.failed.title"),
            description: t("publishing.toast.failed.body"),
            tone: "danger",
            ...(retry ? { action: { label: t("publishing.toast.failed.retry"), onAction: retry } } : {}),
          });
          return;
      }
    },
    [locale, router, t],
  );

  const publishRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const publish = useCallback(async () => {
    if (!now.current.manual || !begin()) return;
    try {
      // The version the creator has seen: a newer one from elsewhere, met by the flush or loaded while the publish
      // was on its way, means "stale" and never "Veröffentlicht" (ADR 0098).
      const revision = storeRevision();
      flush();
      const result = await accountStore.publish().catch(failed);
      const kind = publishToastKind(result, storeRevision() !== revision);
      // A failure the creator can try again keeps the sheet open; anything else ends it.
      if (kind !== "failed" && kind !== "tooMany") setSheet(false);
      show(kind, () => void publishRef.current());
    } finally {
      end();
    }
  }, [begin, end, flush, show]);
  useEffect(() => {
    publishRef.current = publish;
  }, [publish]);

  const setManualRef = useRef<(on: boolean) => Promise<void>>(() => Promise.resolve());
  const setManual = useCallback(
    async (on: boolean) => {
      if (!now.current.available || !begin()) return;
      try {
        flush();
        const result = await accountStore.setManualPublishing(on).catch(failed);
        if (result.ok) {
          toast({ title: t(`publishing.toast.${on ? "on" : "off"}.title`), description: t(`publishing.toast.${on ? "on" : "off"}.body`), tone: "success" });
        } else {
          show(publishToastKind(result, false), () => void setManualRef.current(on));
        }
      } finally {
        end();
      }
    },
    [begin, end, flush, show, t],
  );
  useEffect(() => {
    setManualRef.current = setManual;
  }, [setManual]);

  const startByDefault = useCallback(() => {
    // Busy from the start: Home, which the flow opens next, must not offer the switch that is about to be on.
    if (!MANUAL_FOR_NEW_ACCOUNTS || !now.current.available || now.current.manual || !begin()) return;
    void (async () => {
      // The details the welcome flow is still fetching first (at most ENRICH_WAIT_MS), then the editor's waiting
      // change, so visitors keep the page as it was finished. No toast; a failure leaves the account off, and the
      // Home card offers the switch later.
      try {
        await whenEnriched();
        flush();
        await accountStore.setManualPublishing(true).catch(failed);
      } finally {
        end();
      }
    })();
  }, [begin, end, flush, whenEnriched]);

  const openSheet = useCallback(() => {
    if (now.current.manual) setSheet(true);
  }, []);

  const discard = useCallback(() => {
    if (now.current.manual && !running.current) setAsking(true);
  }, []);

  const confirmDiscard = useCallback(() => {
    setAsking(false);
    if (!begin()) return;
    void (async () => {
      try {
        // Real accounts read the published copy again first: another tab or device may have published (then the
        // newer version comes back) or switched off (then there is nothing to go back to). A failed read keeps the
        // copy this tab has.
        if (!accountStore.demo) await accountStore.refreshRelease({ force: true }).catch(() => undefined);
        const current = accountStore.getSnapshot();
        const released = current.status === "signedIn" ? current.site.release : undefined;
        setSheet(false);
        if (!released) {
          show("notManual");
          return;
        }
        const before = latest();
        // With the page's own settings in place, the page takes this very object, so the Undo below finds it.
        const doc = withSettings(discardDoc({ release: released }, before), before.profile);
        dispatch({ type: "replace", doc });
        toast({
          title: t("publishing.toast.discarded"),
          undoable: { before },
          action: { label: t("undo"), onAction: () => dispatch(latest() === doc ? { type: "undo" } : { type: "replace", doc: before }) },
        });
      } finally {
        end();
      }
    })();
  }, [begin, dispatch, end, latest, show, t]);

  const value = useMemo<Publishing>(
    () => ({ available, manual, unpublished, publishedAt, busy, openSheet, publish, discard, setManual, startByDefault, live }),
    [available, manual, unpublished, publishedAt, busy, openSheet, publish, discard, setManual, startByDefault, live],
  );
  const question = useMemo<DiscardQuestion>(() => ({ asking: asking && manual, setAsking, confirm: confirmDiscard }), [asking, manual, confirmDiscard]);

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
