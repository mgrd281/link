"use client";

import { toast } from "@linkyo/ui";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef } from "react";

import { accountStore } from "@/features/account/store";
import type { PublishResult } from "@/features/account/types";
import { discardDoc, sameContent } from "@/features/publishing/release";

import { storeRevision, useSite, withSettings } from "../site-context";
import { publishToastKind, type PublishToastKind } from "./outcome";
import { useDiscardQuestion, usePublishing } from "./publishing-context";

/*
 * What the publishing controls do (ADR 0098): publish, discard and switch, each with the toast it ends with. Only the
 * modules that ask for them import this file: the publish sheet (lazy), Home's offer (lazy) and Settings' switch (its
 * screen's chunk), so the dashboard's first load carries none of it (boundaries.test.ts). The provider keeps the state
 * they share: one operation at a time (`ops.begin`/`ops.end`), what is true now (`ops.now`) and the sheet.
 */

export interface PublishActions {
  /** Saves first, then publishes the version the creator has seen; never says "Veröffentlicht" after a newer one. */
  publish: () => Promise<void>;
  /** Switches manual publishing on or off, with its toast. */
  setManual: (on: boolean) => Promise<void>;
  /** The discard question's yes: the working copy goes back to what visitors see (one undo step). */
  confirmDiscard: () => void;
}

const failed = (): PublishResult => ({ ok: false, error: "serverError" });

/** The publishing actions, for a control inside the creator's own provider (null outside it). */
export function usePublishActions(): PublishActions | null {
  const t = useTranslations("app");
  // Next's own router, as the provider's: the address carries the language itself (localePrefix "always").
  const router = useRouter();
  const locale = useLocale();
  const publishing = usePublishing();
  const question = useDiscardQuestion();
  const { dispatch, flush, latest } = useSite();
  const ops = publishing?.ops;
  const setAsking = question?.setAsking;

  /** The toast a publish, a discard or a switch ends with (spec §3.3). `retry` backs "Erneut versuchen". */
  const show = useCallback(
    (kind: PublishToastKind, retry?: () => void) => {
      switch (kind) {
        case "published":
          toast({
            title: t("publishing.toast.published.title"),
            // Paused, nobody sees it yet: the sheet's own sentence.
            description: t(latest().profile.visibility?.paused ? "publishing.sheet.descriptionPaused" : "publishing.toast.published.body"),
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
    [latest, locale, router, t],
  );

  const publishRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const publish = useCallback(async () => {
    if (!ops?.now().manual || !ops.begin()) return;
    try {
      // The version the creator has seen: a newer one from elsewhere, met by the flush or loaded while the publish
      // was on its way, means "stale" and never "Veröffentlicht" (ADR 0098).
      const revision = storeRevision();
      flush();
      const result = await accountStore.publish().catch(failed);
      const kind = publishToastKind(result, storeRevision() !== revision);
      // A failure the creator can try again keeps the sheet open; anything else ends it.
      if (kind !== "failed" && kind !== "tooMany") ops.closeSheet();
      show(kind, () => void publishRef.current());
    } finally {
      ops.end();
    }
  }, [flush, ops, show]);
  useEffect(() => {
    publishRef.current = publish;
  }, [publish]);

  const setManualRef = useRef<(on: boolean) => Promise<void>>(() => Promise.resolve());
  const setManual = useCallback(
    async (on: boolean) => {
      if (!ops?.now().available || !ops.begin()) return;
      try {
        flush();
        const result = await accountStore.setManualPublishing(on).catch(failed);
        if (result.ok) {
          toast({ title: t(`publishing.toast.${on ? "on" : "off"}.title`), description: t(`publishing.toast.${on ? "on" : "off"}.body`), tone: "success" });
        } else {
          show(publishToastKind(result, false), () => void setManualRef.current(on));
        }
      } finally {
        ops.end();
      }
    },
    [flush, ops, show, t],
  );
  useEffect(() => {
    setManualRef.current = setManual;
  }, [setManual]);

  const confirmDiscard = useCallback(() => {
    setAsking?.(false);
    if (!ops?.begin()) return;
    void (async () => {
      try {
        // Real accounts read the published copy again first: another tab or device may have published (then the
        // newer version comes back) or switched off (then there is nothing to go back to). A failed read keeps the
        // copy this tab has.
        if (!accountStore.demo) await accountStore.refreshRelease({ force: true }).catch(() => undefined);
        const current = accountStore.getSnapshot();
        const released = current.status === "signedIn" ? current.site.release : undefined;
        ops.closeSheet();
        if (!released) {
          show("notManual");
          return;
        }
        const before = latest();
        // With the page's own settings in place, the page takes this very object, so the Undo below finds it.
        const doc = withSettings(discardDoc({ release: released }, before), before.profile);
        // Nothing left to discard (published meanwhile): no undo step, and no "Änderungen verworfen".
        if (sameContent(doc, before)) return;
        dispatch({ type: "replace", doc });
        toast({
          title: t("publishing.toast.discarded"),
          undoable: { before },
          action: { label: t("undo"), onAction: () => dispatch(latest() === doc ? { type: "undo" } : { type: "replace", doc: before }) },
        });
      } finally {
        ops.end();
      }
    })();
  }, [dispatch, latest, ops, setAsking, show, t]);

  return useMemo(() => (ops ? { publish, setManual, confirmDiscard } : null), [ops, publish, setManual, confirmDiscard]);
}
