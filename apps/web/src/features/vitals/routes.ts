import { internalPath } from "../../i18n/pathnames";

/**
 * The kinds of pages a loading time can belong to: names and numbers are "*". This closed list is what keeps names out of
 * the table (`web_vitals`); routes.test.ts compares it with the folders of app/[locale]. Not measured: the checkout, the
 * booking pages, the design showcases and `/admin/orders/[id]/proposal`, the only address of four parts.
 */
export const VITALS_ROUTES: readonly string[] = [
  "/", "/admin", "/admin/activity", "/admin/analytics", "/admin/bookings", "/admin/bookings/*", "/admin/creators", "/admin/creators/*",
  "/admin/customers", "/admin/customers/*", "/admin/orders", "/admin/orders/*", "/admin/preview/*", "/admin/referrals",
  "/admin/reports", "/admin/security", "/admin/subscriptions", "/admin/team", "/admin/templates", "/agb", "/app", "/app/analytics",
  "/app/bookings", "/app/bookings/*", "/app/build", "/app/connect/*", "/app/design", "/app/editor", "/app/fans", "/app/invite", "/app/languages", "/app/media-kit", "/app/orders/*",
  "/app/preview", "/app/preview/media-kit", "/app/proposals/*", "/app/settings", "/app/settings/*", "/app/suggestions/*", "/app/welcome", "/app/work",
  "/changelog", "/datenschutz", "/fans/confirm", "/fans/sent", "/fans/unsubscribe", "/funktionen", "/hilfe", "/i/*", "/impressum", "/kontakt", "/kuendigen", "/login", "/melden", "/p/*", "/p/*/*",
  "/p/*/media-kit", "/portfolio", "/preise", "/service", "/sicherheit", "/signup", "/templates", "/ueber-uns", "/widerruf",
  "/widerrufsbelehrung", "/u/*", "/u/*/*", "/u/*/media-kit",
];

const KNOWN = new Set(VITALS_ROUTES);

/**
 * The kind of page a report names, or null. An English or Arabic address word ("/pricing") becomes the folder's German
 * one; the words name one page each, so no language is needed.
 */
export function vitalsRoute(sent: string): string | null {
  const path = internalPath("en", sent);
  return KNOWN.has(path) ? path : null;
}
