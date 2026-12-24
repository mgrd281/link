import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { beaconScript } from "@/features/analytics/beacon-script";

import { vitalsScript } from "./script";

/**
 * The loading-time script sends nothing from a page that carries one of its marks. The home page's deck once carried an
 * attribute of the same name, so the home page was never measured, and a click to it took the report of the page before
 * along. Each mark therefore belongs to one file, and no other source names it.
 */
const ROOT = path.resolve(import.meta.dirname, "../../../../..");
const FOLDERS = ["apps/web/src", "packages/blocks/src", "packages/ui/src", "packages/tokens"];
const READERS = ["apps/web/src/features/analytics/beacon-script.ts", "apps/web/src/features/vitals/script.ts"];

const sources = FOLDERS.flatMap((folder) =>
  readdirSync(path.join(ROOT, folder), { recursive: true, encoding: "utf8" })
    .filter((file) => /\.(tsx?|mjs|css)$/.test(file) && !/\.test\.tsx?$/.test(file) && !/(^|\/)node_modules\//.test(file))
    .map((file) => `${folder}/${file.replaceAll(path.sep, "/")}`),
);

/** The files that name an attribute, also as `dataset.pagePaused`; `data-x-note` is another one than `data-x`. */
const naming = (mark: string) => {
  const inScript = mark.slice(5).replace(/-(.)/g, (_, letter: string) => letter.toUpperCase());
  const written = new RegExp(`${mark}(?![\\w-])|dataset\\??\\.${inScript}\\b`);
  return sources.filter((file) => !READERS.includes(file) && written.test(readFileSync(path.join(ROOT, file), "utf8"))).sort();
};
const marks = [...new Set([...vitalsScript(1).matchAll(/\[(data-[a-z-]+)\]/g)].map(([, mark]) => mark!))];

describe("the marks that keep the loading-time script silent", () => {
  it("reads enough files to mean something", () => {
    expect(sources.length).toBeGreaterThan(1000);
    expect(sources).toContain("apps/web/src/features/marketing/hero-deck.tsx");
  });

  it("are each carried by one file, and by no component of the website or the dashboard", () => {
    expect(Object.fromEntries(marks.map((mark) => [mark, naming(mark)]))).toEqual({
      "data-page-paused": ["apps/web/src/features/creator/paused-page.tsx"],
      "data-missing": ["apps/web/src/features/vitals/missing-mark.tsx"],
    });
  });

  it("the counter of creator pages stops at the same mark of a paused page", () => {
    expect(beaconScript("mira")).toContain('"[data-page-paused],[data-uncounted]"');
    expect(readFileSync(path.join(ROOT, "apps/web/src/features/creator/paused-page.tsx"), "utf8")).toMatch(/<div data-page-paused\s/);
  });
});
