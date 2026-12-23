import { lucideAliasOptions } from "./lucide-aliases.js";

/**
 * Pages strangers open (the report form, the legal pages, the booking flow) never load the dashboard's code (programme
 * H2.6). `@/app/…` is Next's folder of routes and stays allowed, and so does `features/app-mode`.
 */
export const VISITOR_FOLDERS = ["**/features/moderation/**", "**/features/legal/**", "**/features/bookings/visitor/**"];

/**
 * `no-restricted-imports` options for these folders. A later entry replaces the options of the one before it, so the icon
 * rule is repeated here.
 */
export const visitorImportOptions = {
  ...lucideAliasOptions,
  patterns: [
    {
      regex: "^(?:@/features/|(?:\\.\\./)+(?:features/)?)app(?:/|$)",
      message: "Pages strangers open must not load the dashboard's code (features/app). Move the shared part to @linkyo/ui or lib.",
    },
  ],
};
