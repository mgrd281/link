"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { backToGate } from "@/features/admin/mfa/step-up";
import { useLoad, type Loaded } from "@/features/admin/orders/load";
import { accessToken } from "@/lib/supabase/access-token";
import { supabaseEnabled } from "@/lib/supabase/config";

import { sampleSystem } from "./sample";
import { judge, readSystem, type Judged, type SystemAnswer } from "./state";

/** How long an answer stands before the card reads again, while its tab is visible. */
const EVERY_MS = 60_000;
const TIMEOUT_MS = 10_000;

export interface SystemReading {
  answer: SystemAnswer;
  judged: Judged;
  /** When it was so: the database's clock; this device's while the migration is missing (there is no age to measure then). */
  at: string;
}

const reading = (answer: SystemAnswer): SystemReading => ({
  answer,
  judged: judge(answer),
  at: answer.database === "missing" ? new Date().toISOString() : answer.database.at,
});

/** One look at the system: the demo's made-up numbers, or our route's answer. Throws when there is none to show. */
export async function askSystem(): Promise<SystemReading> {
  if (!supabaseEnabled) return reading(sampleSystem(Date.now()));
  const token = await accessToken();
  if (token === null) throw new Error("system: no session");
  const response = await fetch("/api/admin/system", {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
  if (response.status === 403 && body?.error === "mfaRequired") await backToGate();
  const answer = response.ok ? readSystem(body) : null;
  if (answer === null) throw new Error(`system: ${String(response.status)}`);
  return reading(answer);
}

/** Something to say aloud: the answer to a press, or that the overall level changed by itself. */
export interface SystemNews {
  reading: SystemReading;
  pressed: boolean;
}

/**
 * The System card's reads: on mount, on the button, 60 seconds after the last answer while the tab is visible, and on
 * coming back to a tab whose answer is that old. One read at a time. A refresh that fails replaces the numbers: an old
 * green card would be a claim nobody can make. Nothing is kept in the browser, and nothing runs once the card is gone.
 */
export function useSystem(): { state: Loaded<SystemReading>; busy: boolean; news: SystemNews | null; refresh: () => Promise<boolean> } {
  const flight = useRef<Promise<SystemReading> | null>(null);
  const last = useRef<{ reading: SystemReading | null; at: number }>({ reading: null, at: 0 });
  const level = useRef<Judged["level"] | null>(null);
  const [busy, setBusy] = useState(false);
  const [news, setNews] = useState<SystemNews | null>(null);

  const read = (): Promise<SystemReading> => {
    const settled = (seen: SystemReading | null) => {
      last.current = { reading: seen, at: Date.now() };
      flight.current = null;
    };
    flight.current ??= askSystem().then(
      (seen) => {
        settled(seen);
        level.current ??= seen.judged.level;
        return seen;
      },
      (error: unknown) => {
        settled(null);
        throw error;
      },
    );
    return flight.current;
  };
  const { state, refresh: readAgain } = useLoad(read, "system");

  const look = useCallback(
    async (pressed: boolean): Promise<boolean> => {
      if (pressed) {
        // Emptied first, so the same sentence is said again.
        setNews(null);
        setBusy(true);
      }
      await readAgain();
      const seen = last.current.reading;
      if (seen !== null && (pressed || seen.judged.level !== level.current)) setNews({ reading: seen, pressed });
      if (seen !== null) level.current = seen.judged.level;
      if (pressed) setBusy(false);
      return seen !== null;
    },
    [readAgain],
  );

  useEffect(() => {
    if (state.status === "loading") return;
    let timer: number | undefined;
    const plan = () => {
      window.clearTimeout(timer);
      if (document.visibilityState !== "visible") return;
      timer = window.setTimeout(() => void look(false), Math.max(0, last.current.at + EVERY_MS - Date.now()));
    };
    plan();
    document.addEventListener("visibilitychange", plan);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", plan);
    };
  }, [state, look]);

  return { state, busy, news, refresh: useCallback(() => look(true), [look]) };
}
