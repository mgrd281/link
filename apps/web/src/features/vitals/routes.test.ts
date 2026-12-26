import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { VITALS_ROUTES, vitalsRoute } from "./routes";

const PAGES = path.resolve(import.meta.dirname, "../../app/[locale]");
/** Not measured: the checkout, the booking pages, the design showcases, the unknown address and the one of four parts (the proposal under an order). */
const LEFT_OUT = /^\/(checkout|design|directions)(\/|$)|\/termin$|^\/\*\*$|^\/admin\/orders\/\*\/\*$/;

/** As the script writes it: under /app and /admin the third part on is "*" (but "media-kit"), like every dynamic part. */
const kind = (file: string) => {
  const parts = path.dirname(file).split(path.sep).filter((part) => part !== "." && !part.startsWith("("));
  const inside = parts[0] === "app" || parts[0] === "admin";
  return `/${parts.map((part, at) => (part.startsWith("[...") ? "**" : part.startsWith("[") || (inside && at >= 2 && part !== "media-kit") ? "*" : part)).join("/")}`;
};
const folders = [...new Set(readdirSync(PAGES, { recursive: true, encoding: "utf8" }).filter((file) => path.basename(file) === "page.tsx").map(kind))];

describe("the kinds of pages a loading time can name", () => {
  it("are the pages under a language and the three of a creator, each once", () => {
    const expected = [...folders.filter((route) => !LEFT_OUT.test(route)), "/u/*", "/u/*/*", "/u/*/media-kit"];
    expect(folders.length).toBeGreaterThan(55);
    expect([...VITALS_ROUTES].sort()).toEqual(expected.sort());
  });

  it("all pass the table's checks", () => {
    for (const route of VITALS_ROUTES) {
      expect(route.length, route).toBeLessThanOrEqual(40);
      expect(route, route).toMatch(/^\/([a-z][a-z-]{0,24}(\/([a-z][a-z-]{0,24}|[*])){0,2})?$/);
    }
  });

  it("are covered by the draft for the privacy policy, area by area", () => {
    const draft = readFileSync(path.resolve(PAGES, "../../../../../docs/drafts/datenschutz-ladezeiten.md"), "utf8").replace(/\s+/g, " ");
    const areas = { "/preise": "unsere Website", "/app": "das Dashboard", "/u/*": "die Seiten der Creator", "/admin": "unseren Teambereich" };
    for (const [route, name] of Object.entries(areas)) {
      expect(VITALS_ROUTES).toContain(route);
      expect(draft, route).toContain(name);
    }
    // The script adds up a page's movements until it is left, not only while it loads.
    expect(draft).toContain("verschiebt, bis die Seite verlassen wird");
  });

  it("are found by the address word of every language", () => {
    expect(vitalsRoute("/preise")).toBe("/preise");
    expect(vitalsRoute("/pricing")).toBe("/preise");
    expect(vitalsRoute("/about")).toBe("/ueber-uns");
    // The contract's versions are one kind of page, and so are those of the AGB part.
    expect(vitalsRoute("/avv/*")).toBe("/avv/*");
    expect(vitalsRoute("/agb/terminbuchung/*")).toBe("/agb/terminbuchung/*");
  });

  it("refuse anything else, a name above all", () => {
    for (const sent of ["", "/mira", "/u/mira", "/p/ronja-feldkamp", "/u/*/mila-hochzeit", "/de/preise", "/preise/", "/preise?x=1", "preise", "/checkout/*", "/avv/2026-12-25", "/agb/terminbuchung/2026-12-25", "/termin", "/p/*/termin", "/constructor", "/__proto__"]) {
      expect(vitalsRoute(sent), sent).toBeNull();
    }
  });
});
