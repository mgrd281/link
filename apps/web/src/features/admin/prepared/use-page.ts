"use client";

import { useCallback, useEffect, useState } from "react";

import { useSite } from "@/features/app/site-context";

import { madeHere } from "../data";
import { useAdmin } from "../session";
import { adminStore } from "../store";
import type { PreparedDraft } from "../types";
import { pageOf, readWhole, refreshPrepared, saver, watchPage } from "./store";

export interface PageToOpen {
  /** Only with everything on it: a draft of this browser, or a page of the team that was read whole. */
  draft: PreparedDraft | undefined;
  /** `ready` without a draft: there is none under this link. */
  status: "ready" | "loading" | "failed";
  /** Reads once more what could not be read. */
  retry: () => Promise<void>;
}

/**
 * The page a screen opens by its link. A page of the team is read whole first. A draft that was made in this browser waits
 * for the team's list, because its link may be a page of the team's (then it moves, `adminStore.rekey`); a copy of a page
 * of the code cannot meet one.
 */
export function usePreparedPage(slug: string): PageToOpen {
  const { db, prepared } = useAdmin();
  const known = db.drafts[slug];
  const light = known?.server?.whole === false;
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => watchPage(slug), [slug]);
  useEffect(() => {
    if (!light || failed === slug) return;
    let here = true;
    void readWhole(slug).then((read) => {
      if (here && read === "failed") setFailed(slug);
    });
    return () => {
      here = false;
    };
  }, [light, failed, slug]);
  const retry = useCallback(async () => {
    if (light) {
      if ((await readWhole(slug)) !== "failed") setFailed(null);
    } else await refreshPrepared();
  }, [light, slug]);

  if (known?.server) return { draft: light ? undefined : known, status: !light ? "ready" : failed === slug ? "failed" : "loading", retry };
  if (known && (!madeHere(known) || (prepared !== "loading" && prepared !== "failed"))) return { draft: known, status: "ready", retry };
  return { draft: undefined, status: prepared === "loading" || prepared === "failed" ? prepared : "ready", retry };
}

/**
 * What every panel of the Settings tab calls before it acts: stores what was typed last, waits until the page is stored,
 * and answers it as it now is; null when something is not stored (the save line says what). The editor holds a change
 * back for a moment, so an action that only looked at the queue would go out without the last sentence.
 */
export function useStored(slug: string): () => Promise<PreparedDraft | null> {
  const { flush } = useSite();
  return useCallback(async () => {
    flush();
    if (!pageOf(slug)) return adminStore.draft(slug) ?? null;
    return (await saver.settled(slug)) ? (pageOf(slug) ?? null) : null;
  }, [flush, slug]);
}
