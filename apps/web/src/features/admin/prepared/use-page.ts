"use client";

import { useCallback, useEffect, useState } from "react";

import { madeHere } from "../data";
import { useAdmin } from "../session";
import type { PreparedDraft } from "../types";
import { refreshPrepared, teamStore } from "./pages";

export interface PageToOpen {
  /** Only with everything on it: a draft of this browser, or a page of the team that was read whole. */
  draft: PreparedDraft | undefined;
  /** `ready` without a draft: there is none under this link. */
  status: "ready" | "loading" | "failed";
  /** The draft of this browser that was open here has this link now: a page of the team got the old one. */
  moved: string | undefined;
  /** Reads once more what could not be read. */
  retry: () => Promise<void>;
}

/**
 * The page a screen opens by its link. A page of the team is read whole first. A draft that was made in this browser waits
 * for the team's list, because its link may be a page of the team's (then it moves, `rekey`), and opens all the same when
 * the list does not come; a copy of a page of the code cannot meet one.
 */
export function usePreparedPage(slug: string): PageToOpen {
  const { db, prepared } = useAdmin();
  const known = db.drafts[slug];
  const light = known?.server?.whole === false;
  const [failed, setFailed] = useState<string | null>(null);
  const team = prepared === "team";
  useEffect(() => (team ? teamStore()?.watchPage(slug) : undefined), [team, slug]);
  useEffect(() => {
    if (!light || failed === slug) return;
    let here = true;
    void teamStore()
      ?.readWhole(slug)
      .then((read) => {
        if (here && read === "failed") setFailed(slug);
      });
    return () => {
      here = false;
    };
  }, [light, failed, slug]);
  const retry = useCallback(async () => {
    if (!light) await refreshPrepared();
    else if ((await teamStore()?.readWhole(slug)) !== "failed") setFailed(null);
  }, [light, slug]);

  const moved = teamStore()?.movedTo(slug);
  if (known?.server) return { draft: light ? undefined : known, status: !light ? "ready" : failed === slug ? "failed" : "loading", moved, retry };
  if (known && (!madeHere(known) || prepared !== "loading")) return { draft: known, status: "ready", moved, retry };
  return { draft: undefined, status: prepared === "loading" || prepared === "failed" ? prepared : "ready", moved, retry };
}
