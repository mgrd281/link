import { LUCIDE_ALIAS_SEVERITY, lucideAliasOptions } from "./lucide-aliases.js";

/**
 * Pages strangers open (the report form, the legal pages, the booking flow) never load the dashboard's code (programme
 * H2.6). `@/app/…` is Next's folder of routes and stays allowed, and so does `features/app-mode`.
 */
export const VISITOR_FOLDERS = ["**/features/moderation/**", "**/features/legal/**", "**/features/bookings/visitor/**"];

const DASHBOARD = "^(?:@/features/|(?:\\.\\./)+(?:features/)?)app(?:/|$)";
const MESSAGE = "Pages strangers open must not load the dashboard's code (features/app). Move the shared part to @linkyo/ui or lib.";
/** The same pattern in a selector, whose `/…/` ends at the first slash, escaped or not. */
const IN_SELECTOR = `/${DASHBOARD.replaceAll("/", "\\u002F")}/`;

/**
 * `no-restricted-imports` options for these folders. A later entry replaces the options of the one before it, so the icon
 * rule is repeated here.
 */
export const visitorImportOptions = { ...lucideAliasOptions, patterns: [{ regex: DASHBOARD, message: MESSAGE }] };

/** What holds in these folders. `no-restricted-imports` does not see `import("…")`, so a second rule looks for that. */
export const visitorRules = {
  "no-restricted-imports": [LUCIDE_ALIAS_SEVERITY, visitorImportOptions],
  "no-restricted-syntax": [
    "error",
    { selector: `ImportExpression[source.value=${IN_SELECTOR}]`, message: MESSAGE },
    { selector: `ImportExpression[source.quasis.0.value.cooked=${IN_SELECTOR}]`, message: MESSAGE },
  ],
};
