import { describe, expect, it } from "vitest";

import { firstLoad, pagesIn } from "@/lib/client-closure";

/**
 * What the dashboard and the team area load before anyone asks for it (ADR 0137): never Zod (the sheets that check with it, and
 * the import of a page file, bring it when they open) and never the list of Linkyo's own pictures (`useOwnerPicture`
 * asks for it when a page has one). A failure prints the page and the imports that lead there.
 */
const PAGES = [...pagesIn("app/[locale]/app"), ...pagesIn("app/[locale]/admin")];
const PICTURES = "features/directions/shared/media.ts";
/** The three files that draw a whole page of a creator with its pictures: a screen that shows one brings the list with it. */
const DRAWS_A_PAGE = ["features/directions/poster/renderer.tsx", "features/media-kit/page.tsx", "features/examples/gallery-card.tsx"];
/** The screens that show one. Any other that gets the list through one of the three files has a page in it for nothing. */
const SHOWS_A_PAGE = [
  "app/[locale]/admin/(shell)/creators/[slug]/page.tsx",
  "app/[locale]/admin/(shell)/orders/[id]/page.tsx",
  "app/[locale]/admin/(shell)/templates/page.tsx",
  "app/[locale]/admin/preview/[slug]/page.tsx",
  "app/[locale]/app/build/page.tsx",
  "app/[locale]/app/preview/media-kit/page.tsx",
  "app/[locale]/app/preview/page.tsx",
  "app/[locale]/app/proposals/[id]/page.tsx",
];

const waysTo = (target: string, stopAt: readonly string[] = []) =>
  Object.fromEntries(
    PAGES.flatMap((page) => {
      const way = firstLoad(page, { stopAt }).get(target);
      return way ? [[page, way.join(" > ")]] : [];
    }),
  );

// The first walk reads every file of 43 pages: more than the usual five seconds on a busy machine.
describe("the first load of the dashboard and the team area", { timeout: 20_000 }, () => {
  it("knows its pages", () => {
    expect(PAGES.length).toBeGreaterThanOrEqual(43);
  });

  it("brings no Zod", () => {
    expect(waysTo("zod")).toEqual({});
  });

  it("brings no list of Linkyo's own pictures, but where a screen shows a whole page", () => {
    const ways = waysTo(PICTURES);
    expect(Object.fromEntries(Object.entries(ways).filter(([page]) => !SHOWS_A_PAGE.includes(page)))).toEqual({});
    // Each of the eight still needs its place here: one that brings the list no more has to leave it.
    expect(Object.keys(ways).sort()).toEqual(SHOWS_A_PAGE);
  });

  it("brings the list on those screens only with the page they show", () => {
    expect(waysTo(PICTURES, DRAWS_A_PAGE)).toEqual({});
  });

  // The kit's own root is left out: where one of its names cannot be told, it stands for the whole kit.
  it("brings the log-out's question only with the row in Settings, not with every page of the dashboard", () => {
    const ways = waysTo("packages/ui/src/dialog.tsx", ["packages/ui/src/index.ts"]);
    expect(Object.values(ways).filter((way) => way.includes("features/app/log-out.tsx"))).toEqual([]);
    expect(Object.keys(ways)).not.toContain("app/[locale]/app/(shell)/page.tsx");
    expect(Object.keys(ways)).toContain("app/[locale]/app/(shell)/settings/page.tsx");
  });
});
