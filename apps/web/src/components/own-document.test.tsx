import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { OwnDocument, startedElsewhere } from "./own-document";

vi.mock("next/navigation", () => ({ usePathname: () => "/de/admin" }));

const TEAM = "^/(?:de|en|ar)(?:/admin(?:/.*)?)/?$";

describe("startedElsewhere", () => {
  it("is false without a pattern, without an entry, and for an entry that is no address", () => {
    expect(startedElsewhere(null, "http://x/de/app", "/de/admin")).toBe(false);
    expect(startedElsewhere(TEAM, undefined, "/de/admin")).toBe(false);
    expect(startedElsewhere(TEAM, "not an address", "/de/admin")).toBe(false);
  });

  it("is false for the page's own address, whatever the pattern says, so no page loads twice", () => {
    expect(startedElsewhere("$^", "http://x/de/admin?next=1", "/de/admin")).toBe(false);
  });

  it("is true when the document began where the policy does not fit", () => {
    expect(startedElsewhere(TEAM, "http://x/de/app", "/de/admin")).toBe(true);
    expect(startedElsewhere(TEAM, "http://x/de/admin", "/de/admin/customers")).toBe(false);
  });
});

describe("OwnDocument on the server", () => {
  it("draws what is inside, never the fallback", () => {
    expect(renderToStaticMarkup(h(OwnDocument, { fits: TEAM, fallback: h("p", null, "splash"), children: h("p", null, "inside") }))).toBe("<p>inside</p>");
  });
});

describe("while the page loads itself anew", () => {
  it("every area shows something in its place that tells a screen reader so: on a slow line that takes seconds", () => {
    const app = path.resolve(import.meta.dirname, "../app");
    const says = [/<BrandSplash \/>/, /<FormWaiting form="(?:login|signup)" \/>/, /<CheckoutSkeleton \/>\s*<p role="status"/];
    const uses = readdirSync(app, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".tsx") && !file.endsWith(".test.tsx"))
      .flatMap((file) => [...readFileSync(path.join(app, file), "utf8").matchAll(/<OwnDocument\b.*?<\/OwnDocument>/gs)].map(([use]) => [file, use] as const));
    expect(uses.length).toBeGreaterThanOrEqual(4);
    for (const [file, use] of uses) expect(says.some((said) => said.test(use)), file).toBe(true);
  });
});
