"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import { opensBeforeWelcome } from "@/features/app/assistants/before-welcome";
import { INTENT_RETURN } from "@/features/app/install/intents";
import { useRouter } from "@/i18n/navigation";

import { accountStore, useAccount } from "../store";
import type { KnownUsername } from "../types";
import { localUsernameStatus, normalizeUsername } from "../username";
import { CHECK_DELAY } from "../username-check";

const noop = () => () => undefined;

/** A query parameter, read without an effect (empty during server render). */
export function useSearchParam(name: string): string {
  return useSyncExternalStore(
    noop,
    () => new URLSearchParams(window.location.search).get(name) ?? "",
    () => "",
  );
}

/**
 * Only in-app destinations are allowed after log-in (no open redirects). Home may carry the Add sheet
 * a shortcut or a share asked for (`INTENT_RETURN`: `/app?add=1`, `/app?shared=<encoded link>`).
 */
export const safeNext = (value: string): string | null =>
  /^\/(?:app|admin)(?:\/[\w/-]*)?$/.test(value) || /^\/admin(?:\/[\w/-]*)?\?[\w=&,-]+$/.test(value) || /^\/checkout\/(?:pro|service\?package=(?:start|premium))$/.test(value) || INTENT_RETURN.test(value) ? value : null;

/** The other sign-in page's address (`/login` or `/signup`), with where this visitor wanted to go. */
export const withNext = (page: "/login" | "/signup", next: string): string => {
  const wanted = safeNext(next);
  return wanted ? `${page}?next=${encodeURIComponent(wanted)}` : page;
};

/**
 * Auth pages are for signed-out people. As soon as there is a session (after sign-up, log-in, or
 * when someone opens /login while signed in) this sends them on: new accounts to the welcome flow (first to the AI
 * assistant they came from, ADR 0144), everyone else to where they wanted to go or the dashboard.
 */
export function useLeaveWhenSignedIn() {
  const snapshot = useAccount();
  const router = useRouter();
  const next = useSearchParam("next");
  useEffect(() => {
    // Signed in, but the account could not be read: the gate behind this page says so and reads again.
    if (snapshot.status === "loading" && snapshot.failed) router.replace(safeNext(next) ?? "/app");
    if (snapshot.status !== "signedIn") return;
    const wanted = safeNext(next);
    router.replace(snapshot.site.onboarded ? (wanted ?? "/app") : wanted && opensBeforeWelcome(wanted) ? wanted : "/app/welcome");
  }, [snapshot, router, next]);
  return snapshot.status === "signedIn";
}

/**
 * Live check of a username while it is typed: format and reserved names at once, "taken" a moment
 * later (real accounts ask the server). `checking` until the answer for this exact name is in; `unknown` when
 * nobody could say: show nothing then and let the form go on, the server decides.
 */
export function useUsernameStatus(input: string, current?: string): KnownUsername | "checking" | null {
  const name = normalizeUsername(input);
  const skip = !name || name === current;
  const local = skip ? null : localUsernameStatus(name);
  const [answer, setAnswer] = useState<{ name: string; status: KnownUsername } | null>(null);
  useEffect(() => {
    if (local !== "ok") return;
    let live = true;
    const timer = window.setTimeout(
      () => {
        void accountStore.usernameStatus(name).then((status) => {
          if (live) setAnswer({ name, status });
        });
      },
      accountStore.demo ? 0 : CHECK_DELAY,
    );
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [name, local]);
  if (skip) return null;
  if (local !== "ok") return local;
  return answer?.name === name ? answer.status : "checking";
}
