"use client";

import { useLocale } from "next-intl";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { bookingLocale } from "@/features/bookings/format";

import { missingLegalFields } from "../legal";

import { errorCode, type BookingsClient, type BookingsErrorCode, type BookingsState, type OwnerLocale } from "./types";

/*
 * Buchungen's shared state (ADR 0110 §14): the client (the demo's, or the real one, each loaded only when the place
 * opens, so neither reaches the dashboard's first load), `my_bookings_state()` read on focus and every 2 minutes while
 * the page is visible, a version every list reloads on, the ids already seen (so a booking made elsewhere is announced
 * once and marked "Neu"), and the sheets every pane can open: the detail, "Buchung eintragen", "Abwesenheit eintragen".
 */

/** How often the state is read while the page is visible. */
export const POLL_MS = 2 * 60 * 1000;

export type SheetRequest = { kind: "detail"; id: string } | { kind: "add" } | { kind: "timeOff" } | null;

export interface BookingsContextValue {
  client: BookingsClient | null;
  state: BookingsState | null;
  /** Why the last read failed (`offline`, `failed`, …), null after a good one. */
  failure: BookingsErrorCode | null;
  /** The account's zone (the settings'), Berlin until they are read. */
  zone: string;
  /** The dashboard's language and its pinned locale for dates and times. */
  lang: OwnerLocale;
  locale: string;
  /** Every list and the week view read again when this changes. */
  version: number;
  /** The place's clock: the time of the last read (what has started, what is past). */
  now: number;
  /** Reads the state again and bumps `version` (after an action, on focus, on the timer). */
  refresh: () => void;
  /** The settings' revision for the next save, kept current by every save. */
  revision: number;
  setRevision: (revision: number) => void;
  /** Ids of bookings that arrived while the place was open, marked "Neu". */
  fresh: ReadonlySet<string>;
  /** Hands the rows a list read: new ones (created after the place opened, not by this tab) are marked and announced. */
  noticeRows: (rows: readonly { id: string; createdAt: string }[]) => void;
  /** Rows this tab made itself are never announced. */
  ownRow: (id: string) => void;
  /** A polite message for screen readers (the live region in the place). */
  say: (text: string) => void;
  spoken: string;
  sheet: SheetRequest;
  open: (request: SheetRequest) => void;
}

const BookingsContext = createContext<BookingsContextValue | null>(null);

export function useBookings(): BookingsContextValue {
  const value = useContext(BookingsContext);
  if (!value) throw new Error("useBookings() outside <BookingsProvider>");
  return value;
}

/**
 * The demo's client in a demo build or a demo account; the real one otherwise. The account is read from the store here,
 * when the place opens, and not imported by the place's code: the dashboard has the store loaded already, and a static
 * import (of the store, or of the site context around it) from this layout's code would re-cut the shared chunks of the
 * dashboard and of the marketing pages and grow their first load (plan B6 budgets). Reading it once is enough: the
 * dashboard's gate keys everything under it by the account (gate.tsx), so another account opens the place anew.
 */
async function loadClient(lang: OwnerLocale): Promise<BookingsClient> {
  const [{ accountStore }, { supabaseEnabled }] = await Promise.all([import("@/features/account/store"), import("@/lib/supabase/config")]);
  if (!supabaseEnabled || accountStore.demo) {
    const signedIn = accountStore.getSnapshot();
    if (signedIn.status !== "signedIn") throw new Error("signed out");
    const { createDemoClient } = await import("./demo-client");
    // The gate reads the page as the database would: its legal notice and whether it is paused.
    const site = () => {
      const snapshot = accountStore.getSnapshot();
      if (snapshot.status !== "signedIn") return null;
      return { legalMissing: missingLegalFields(snapshot.site.legal).length > 0, paused: snapshot.site.page.profile.visibility?.paused === true };
    };
    return createDemoClient({ account: signedIn.account.id, locale: lang, site });
  }
  const { realClient } = await import("./real-client");
  return realClient;
}

export function BookingsProvider({ children, onFresh }: { children: ReactNode; onFresh: (count: number) => string }) {
  const lang = useLocale() as OwnerLocale;
  const locale = useMemo(() => bookingLocale(lang), [lang]);
  const [client, setClient] = useState<BookingsClient | null>(null);
  const [state, setState] = useState<BookingsState | null>(null);
  const [failure, setFailure] = useState<BookingsErrorCode | null>(null);
  const [version, setVersion] = useState(0);
  const [revision, setRevision] = useState(0);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [spoken, setSpoken] = useState("");
  const [sheet, setSheet] = useState<SheetRequest>(null);
  // When the place opened: bookings created before are no news.
  const [opened] = useState(() => Date.now());
  const [now, setNow] = useState(opened);
  const seen = useRef(new Set<string>());
  const own = useRef(new Set<string>());
  const synced = useRef(false);

  useEffect(() => {
    let live = true;
    loadClient(lang).then(
      (loaded) => {
        if (live) setClient(loaded);
      },
      () => {
        if (live) setFailure("failed");
      },
    );
    return () => {
      live = false;
    };
  }, [lang]);

  const read = useCallback((): Promise<void> => {
    if (!client) return Promise.resolve();
    return client.state().then(
      (next) => {
        setNow(Date.now());
        setState(next);
        setRevision(next.settings.revision);
        setFailure(null);
        // The e-mails go out in the dashboard's language (owner_locale, plan B6 item 2a): kept in step once a row exists.
        if (synced.current || next.settings.revision === 0 || next.settings.ownerLocale === lang) return;
        synced.current = true;
        client.saveSettings({ ownerLocale: lang }, next.settings.revision).then(setRevision, () => {
          // Another tab saved meanwhile: the next read tries again.
          synced.current = false;
        });
      },
      (error: unknown) => {
        setFailure(errorCode(error));
      },
    );
  }, [client, lang]);

  const refresh = useCallback(() => {
    void read();
    setVersion((current) => current + 1);
  }, [read]);

  // On open, on focus, when the page becomes visible again, and every 2 minutes while it is visible.
  useEffect(() => {
    if (!client) return undefined;
    void read();
    const wake = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, POLL_MS);
    window.addEventListener("focus", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [client, read, refresh]);

  const say = useCallback((text: string) => {
    // A new text each time, so the same message twice is read twice.
    setSpoken("");
    window.setTimeout(() => setSpoken(text), 50);
  }, []);

  const noticeRows = useCallback(
    (rows: readonly { id: string; createdAt: string }[]) => {
      const arrived = rows.filter((row) => !seen.current.has(row.id) && !own.current.has(row.id) && Date.parse(row.createdAt) >= opened);
      for (const row of rows) seen.current.add(row.id);
      if (arrived.length === 0) return;
      setFresh((current) => new Set([...current, ...arrived.map((row) => row.id)]));
      say(onFresh(arrived.length));
    },
    [onFresh, say, opened],
  );

  const ownRow = useCallback((id: string) => {
    own.current.add(id);
  }, []);

  const value = useMemo<BookingsContextValue>(
    () => ({
      client,
      state,
      failure,
      zone: state?.settings.timeZone ?? "Europe/Berlin",
      lang,
      locale,
      version,
      now,
      refresh,
      revision,
      setRevision,
      fresh,
      noticeRows,
      ownRow,
      say,
      spoken,
      sheet,
      open: setSheet,
    }),
    [client, state, failure, lang, locale, version, now, refresh, revision, fresh, noticeRows, ownRow, say, spoken, sheet],
  );
  return <BookingsContext.Provider value={value}>{children}</BookingsContext.Provider>;
}
