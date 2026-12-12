"use client";

import { useEffect, useState } from "react";

import { accountStore } from "@/features/account/store";

/**
 * Whether creator pages take sign-ups now (ADR 0122): the demo always (its sign-up forms are samples), real accounts
 * once the server switch is on (GET /api/fans/status, asked once per visit). Until the answer is in, and when the
 * question fails, real accounts read "not yet": the Add sheet then leaves the sign-up block out, as it did before
 * the fan list existed. Only lazily loaded parts of the dashboard read it (the Add and edit sheets, the editor, the
 * palette, the Fans screen), so the first load carries none of it.
 */
let asked: Promise<boolean> | null = null;
let known: boolean | null = null;

export function fanListAvailable(): Promise<boolean> {
  if (accountStore.demo) return Promise.resolve(true);
  asked ??= fetch("/api/fans/status", { cache: "no-store" })
    .then((response) => (response.ok ? (response.json() as Promise<{ available?: unknown }>) : { available: false }))
    .then((body) => body.available === true)
    .catch(() => false)
    .then((available) => {
      known = available;
      return available;
    });
  return asked;
}

/** The answer, or null while it is being asked (the demo knows at once). */
export function useFanListAvailable(): boolean | null {
  const [available, setAvailable] = useState<boolean | null>(() => (accountStore.demo ? true : known));
  useEffect(() => {
    let live = true;
    void fanListAvailable().then((answer) => {
      if (live) setAvailable(answer);
    });
    return () => {
      live = false;
    };
  }, []);
  return available;
}
