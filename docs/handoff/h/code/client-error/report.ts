import { errorReportsEnabled } from "@/lib/flags";
import { supabaseEnabled } from "@/lib/supabase/config";

import { framesOf, scrubText } from "./scrub";
import { DIGEST, localeOf, NAME, routeOf, type ClientErrorReport, type ErrorKind } from "./shape";

const MAX_PER_PAGE = 5;
/** A file of ours that did not load: Turbopack's ChunkLoadError and each browser's own words for a failed `import()`. */
const CHUNK = /loading (?:css )?chunk|failed to load chunk|dynamically imported module|importing a module script failed/i;
/** Not failures: a request the app cancelled, the browser's note about ResizeObserver, a script of another origin. */
const IGNORED = /^(?:AbortError|ResizeObserver loop|Script error\.?$)/;

const field = (value: unknown, key: string): string => {
  const found = typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined;
  return typeof found === "string" ? found : "";
};

/** The report for an error at an address, or null when there is nothing to say (outside /app and /admin, or no failure of ours). */
export function buildReport(kind: ErrorKind, error: unknown, pathname: string): ClientErrorReport | null {
  const route = routeOf(pathname);
  if (route === null) return null;
  const message = typeof error === "string" ? error : field(error, "message");
  const name = field(error, "name");
  const digest = field(error, "digest");
  const stack = field(error, "stack");
  const frames = framesOf(stack);
  if (name === "AbortError" || IGNORED.test(message) || digest.startsWith("NEXT_")) return null;
  if (message === "" && frames === "" && digest === "") return null;
  // A stack that names an extension and no file of ours is the extension's failure.
  if (frames === "" && stack.includes("-extension://")) return null;
  return {
    k: name === "ChunkLoadError" || CHUNK.test(message) ? "chunk" : kind,
    n: NAME.test(name) ? name : "Error",
    m: scrubText(message),
    s: frames,
    p: route,
    l: localeOf(pathname),
    ...(DIGEST.test(digest) ? { d: digest } : {}),
  };
}

/** What this page load has sent, as sent: the same failure goes out once. */
const sent = new Set<string>();

/** Sends one report, at most five a page load. Off without the switch or real accounts, offline, or for GPC / DNT. */
export function report(kind: ErrorKind, error: unknown): void {
  if (!errorReportsEnabled || !supabaseEnabled || sent.size >= MAX_PER_PAGE) return;
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  if (!nav.onLine || nav.globalPrivacyControl === true || nav.doNotTrack === "1") return;
  const body = buildReport(kind, error, location.pathname);
  if (!body) return;
  const text = JSON.stringify(body);
  if (sent.has(text)) return;
  sent.add(text);
  // `keepalive`: it still goes out when the person reloads at once. No credentials: never sendBeacon, which sends the
  // site's cookies (features/analytics/beacon-script.ts). `origin`: the site's own policy would send the whole address,
  // an order's id and the query with it, in `Referer`.
  void fetch("/api/client-error", { method: "POST", body: text, keepalive: true, credentials: "omit", referrerPolicy: "origin" }).catch(() => undefined);
}

/** What the island's listeners hand over: a crash screen, an uncaught error or a rejection nobody took. */
export function reportEvent(event: Event): void {
  const { error, message, reason } = event as { error?: unknown; message?: string; reason?: unknown };
  if (event.type === "unhandledrejection") report("promise", reason);
  else report(event.type === "error" ? "error" : "screen", error ?? message);
}
