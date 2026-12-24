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

const waysTo = (target: string, stopAt: readonly string[] = []) =>
  Object.fromEntries(
    PAGES.flatMap((page) => {
      const way = firstLoad(page, { stopAt }).get(target);
      return way ? [[page, way.join(" > ")]] : [];
    }),
  );

describe("the first load of the dashboard and the team area", () => {
  it("knows its pages", () => {
    expect(PAGES.length).toBeGreaterThanOrEqual(43);
  });

  it("brings no Zod", () => {
    expect(waysTo("zod")).toEqual({});
  });

  it("brings no list of Linkyo's own pictures, but where a screen draws a whole page", () => {
    expect(waysTo(PICTURES, DRAWS_A_PAGE)).toEqual({});
  });
});
