/**
 * What a client error report holds (ADR 0128, H3.1), shared by the browser that sends it and the route that takes it.
 * Never an account, an address, a query, a cookie or a browser string.
 */
export const KINDS = ["screen", "page", "root", "error", "promise", "chunk"] as const;
export type ErrorKind = (typeof KINDS)[number];

/**
 * k kind · n the error's name · m its message (scrubbed) · s at most five frames of our own files · p the route's
 * pattern · l the language · d Next's digest, when it has one.
 */
export interface ClientErrorReport {
  k: ErrorKind;
  n: string;
  m: string;
  s: string;
  p: string;
  l: "de" | "en" | "ar";
  d?: string;
}

export const NAME = /^[A-Z][A-Za-z]{0,39}$/;
export const DIGEST = /^[\w-]{1,40}$/;
export const FRAMES = /^(?:[\w.~-]{1,80}\.js:\d{1,6}:\d{1,7}(?:\n[\w.~-]{1,80}\.js:\d{1,6}:\d{1,7}){0,4})?$/;

/** Every page under /app and /admin as its pattern (`:id` for a dynamic part); shape.test.ts compares it with the folders. */
export const ROUTES: readonly string[] = [
  "/app", "/app/analytics", "/app/bookings", "/app/bookings/hours", "/app/bookings/options", "/app/bookings/services",
  "/app/build", "/app/connect/:id", "/app/design", "/app/editor", "/app/fans", "/app/invite", "/app/languages", "/app/media-kit", "/app/orders/:id", "/app/preview",
  "/app/preview/media-kit", "/app/proposals/:id", "/app/settings", "/app/settings/account", "/app/settings/address",
  "/app/settings/assistants", "/app/settings/domain", "/app/settings/legal", "/app/settings/plan", "/app/settings/publishing",
  "/app/settings/versions", "/app/settings/visibility", "/app/suggestions/:id", "/app/welcome", "/app/work",
  "/admin", "/admin/activity", "/admin/analytics", "/admin/bookings", "/admin/bookings/:id", "/admin/creators", "/admin/creators/:id", "/admin/customers",
  "/admin/customers/:id", "/admin/orders", "/admin/orders/:id", "/admin/orders/:id/proposal", "/admin/preview/:id",
  "/admin/referrals", "/admin/reports", "/admin/security", "/admin/subscriptions", "/admin/team", "/admin/templates",
];

const LOCALE = /^\/(de|en|ar)(?=\/|$)/;

export const localeOf = (pathname: string): ClientErrorReport["l"] => (LOCALE.exec(pathname)?.[1] as ClientErrorReport["l"] | undefined) ?? "de";

/** The pattern of a dashboard or team address ("/de/app/orders/3f2a…" → "/app/orders/:id"); null anywhere else. */
export function routeOf(pathname: string): string | null {
  const parts = pathname.replace(LOCALE, "").split("/").filter(Boolean);
  const area = parts[0];
  if (area !== "app" && area !== "admin") return null;
  const found = ROUTES.find((route) => {
    const want = route.split("/").slice(1);
    return want.length === parts.length && want.every((word, at) => word === ":id" || word === parts[at]);
  });
  return found ?? `/${area}/*`;
}
