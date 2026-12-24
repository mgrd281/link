import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Only the dashboard and the team area report failures (ADR 0128, H3.1). Their two layouts carry the listener; creator
 * pages, booking pages, the website, sign-up and the checkout load nothing of it, before or after a failure.
 */
const SRC = path.resolve(import.meta.dirname, "../../..");
const read = (file: string) => readFileSync(path.join(SRC, file), "utf8");
const FILES = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .map((file) => file.split(path.sep).join("/"))
  .filter((file) => /\.tsx?$/.test(file) && !/\.(?:test|d)\.tsx?$/.test(file));
const SOURCES = new Map(FILES.map((file) => [file, read(file)]));
const naming = (words: RegExp) => FILES.filter((file) => words.test(SOURCES.get(file) ?? "")).sort();

const OWN = "features/errors/client-error/";
const LAYOUTS = ["app/[locale]/admin/layout.tsx", "app/[locale]/app/layout.tsx"];

describe("the failure reports' island", () => {
  it("is rendered by the two layouts, behind the switch and before their gate", () => {
    expect(naming(/client-error\/island|\bClientErrorIsland\b/)).toEqual([...LAYOUTS, `${OWN}island.tsx`].sort());
    for (const [layout, gate] of [["app/[locale]/app/layout.tsx", "<AppGate>"], ["app/[locale]/admin/layout.tsx", "<AdminGate>"]] as const) {
      const source = read(layout);
      const island = source.indexOf("{errorReportsEnabled ? <ClientErrorIsland /> : null}");
      expect(island, layout).toBeGreaterThan(source.indexOf("<GatedRouteCheck"));
      expect(island, layout).toBeLessThan(source.indexOf(gate));
    }
  });

  it("loads what reports only after a failure, as the two crash pages outside the layouts do", () => {
    const loads = naming(/client-error\/report|import\("\.\/report"\)/);
    expect(loads).toEqual([`${OWN}island.tsx`, "features/errors/error-screen.tsx", "features/errors/global-error-screen.tsx"]);
    for (const file of loads) expect(SOURCES.get(file), file).not.toMatch(/from "[^"]*(?:client-error\/|\.\/)report"/);
    // Nothing else reaches into the folder but the route.
    const outside = naming(/client-error\/(?:scrub|shape|report|server)/).filter((file) => !file.startsWith(OWN) && !loads.includes(file) && !file.startsWith("features/admin/"));
    expect(outside).toEqual(["app/api/client-error/route.ts"]);
  });

  it("is no part of what every page loads: Next puts instrumentation-client.ts into each of them, creator pages included", () => {
    const code = read("instrumentation-client.ts").replace(/\/\*[\s\S]*?\*\//g, "").trim();
    expect(code).toBe(
      "const scope = globalThis as typeof globalThis & { __zod_globalConfig?: Record<string, unknown> };\n(scope.__zod_globalConfig ??= {}).jitless = true;",
    );
  });

  it("is nothing creator pages, booking pages, the website, sign-up or the checkout know of", () => {
    const elsewhere = FILES.filter((file) => /^(?:features\/(?:creator|directions|bookings|marketing|checkout|account\/auth|legal|previews)|app\/(?:b|u|og)|app\/\[locale\]\/(?!app\/|admin\/))\/?/.test(file));
    expect(elsewhere.length).toBeGreaterThan(300);
    // In quotes: an import or an address. The privacy statement's comment may name the folder it describes.
    expect(elsewhere.filter((file) => /"[^"\n]*client-error|linkyo:crash/.test(SOURCES.get(file) ?? ""))).toEqual([]);
  });

  it("hears a crash from the two screens a boundary draws inside the frame, from the phone that shows a page, and a file that did not come: no window event names their errors", () => {
    expect(naming(/"linkyo:crash"/)).toEqual(
      ["app/[locale]/app/(shell)/error.tsx", `${OWN}island.tsx`, "features/app/preview-boundary.tsx", "features/app/sheet-file.ts", "features/errors/shell-screens.tsx"].sort(),
    );
  });
});
