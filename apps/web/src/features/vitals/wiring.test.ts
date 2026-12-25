import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Where the switch and the marks of the loading times are used, read from the files (as beacon.test.ts reads the
 * counter's): a page that forgot one would look and work the same, and only real visitors would be measured wrongly.
 */
const APP = path.resolve(import.meta.dirname, "../../app");
const read = (file: string) => readFileSync(path.join(APP, file), "utf8");

describe("the switch", () => {
  // Whether it is on is checked in lib/flags.test.ts; here, that nothing of the loading times goes past it.
  it("is asked where the script goes into every page under a language", () => {
    const source = read("[locale]/layout.tsx");
    expect(source).toContain('launchQueueInitScript + (webVitalsEnabled() ? vitalsScript(0) : "") }} />');
    expect(source.match(/vitalsScript\(/g)).toHaveLength(1);
  });

  it("is asked where the script goes into a creator page, which must exist, not be paused, and keep its name", () => {
    const source = read("u/[username]/layout.tsx");
    expect(source).toContain("const vitals = view && !view.found.paused && webVitalsEnabled() ? <script data-vitals dangerouslySetInnerHTML={{ __html: vitalsScript(1) }} /> : null;");
    expect(source.match(/vitalsScript\(/g)).toHaveLength(1);
  });

  it("is asked where the team's panel goes into Analysen", () => {
    const source = read("[locale]/admin/(shell)/analytics/page.tsx");
    expect(source).toContain("return <AdminAnalyticsScreen {...(webVitalsEnabled() ? { vitals: true } : {})} />;");
    expect(source.match(/\bvitals\b/g)).toHaveLength(1);
  });

  it("is asked nowhere else in the pages: a new place needs a line here", () => {
    const files = readdirSync(APP, { recursive: true, encoding: "utf8" }).filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file));
    expect(files.filter((file) => /webVitalsEnabled|vitalsScript/.test(read(file))).sort()).toEqual(["[locale]/admin/(shell)/analytics/page.tsx", "[locale]/layout.tsx", "u/[username]/layout.tsx"]);
  });
});

describe("an address that leads nowhere is marked", () => {
  // The website's own page and the example pages'. In the dashboard and the team area, a message inside their own frame.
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
