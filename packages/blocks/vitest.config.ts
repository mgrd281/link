import { defineConfig } from "vitest/config";

/**
 * Every test once ("blocks"). The end rule of synced shows reads a time zone's wall clock through Intl (ADR 0104), so
 * feed-end.test.ts also runs under default languages that write other digits and use another calendar: Node takes its
 * default locale from LC_ALL when a worker starts, so each of these runs in its own forked worker with that variable.
 * LINKYO_TEST_LOCALE tells the test which language it should find.
 */
export default defineConfig({
  test: {
    projects: [
      { extends: true, test: { name: "blocks", include: ["test/**/*.test.ts"] } },
      {
        extends: true,
        test: {
          name: "blocks ar-EG",
          include: ["test/feed-end.test.ts"],
          pool: "forks",
          env: { LC_ALL: "ar_EG.UTF-8", LINKYO_TEST_LOCALE: "ar-EG" },
        },
      },
      {
        extends: true,
        test: {
          name: "blocks fa-IR",
          include: ["test/feed-end.test.ts"],
          pool: "forks",
          env: { LC_ALL: "fa_IR.UTF-8", LINKYO_TEST_LOCALE: "fa-IR" },
        },
      },
    ],
  },
});
