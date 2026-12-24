import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Where the switch and the marks of the loading times are used, read from the files (as beacon.test.ts reads the
 * counter's): a page that forgot one would look and work the same, and only real visitors would be measured wrongly.
 */
const APP = path.resolve(import.meta.dirname, "../../app");
const read = (file: string) => readFileSync(path.join(APP, file), "utf8");

describe("an address that leads nowhere is marked", () => {
  // The website's and the example pages' (the frames of the dashboard and the team area keep their own message inside).
  it.each([
    ["[locale]/not-found.tsx", "<NotFoundScreen />"],
    ["[locale]/p/[slug]/[project]/not-found.tsx", "<ProjectNotFound />"],
    ["[locale]/p/[slug]/media-kit/not-found.tsx", "<KitNotFound words={words} fallback={routing.defaultLocale} />"],
  ])("%s", (file, screen) => {
    const source = read(file);
    expect(source.replace(/\s+/g, " ")).toContain(`return ( <MarkMissing> ${screen} </MarkMissing> );`);
    expect(source.match(/return \(?\s*</g), "the only page this file draws").toHaveLength(1);
  });

  it("[locale]/[...rest]/page.tsx, whose server HTML is the not-found page itself", () => {
    expect(read("[locale]/[...rest]/page.tsx").replace(/\s+/g, " ")).toContain("<MarkMissing> <Suspense fallback={<NotFoundScreen />}> <Missing /> </Suspense> </MarkMissing>");
  });

  it("and below the example pages there is no other one", () => {
    const missing = readdirSync(path.join(APP, "[locale]/p"), { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith("not-found.tsx"));
    expect(missing.sort()).toEqual(["[slug]/[project]/not-found.tsx", "[slug]/media-kit/not-found.tsx"]);
  });
});
