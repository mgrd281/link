import { describe, expect, it } from "vitest";

import { firstLoad, pagesIn } from "@/lib/client-closure";

/**
 * What a visitor's first load carries (ADR 0137). Zod reads forms on the server; in the browser its only question outside the
 * dashboard and the team area was whether an e-mail address is one, which `isEmail` answers (lib/is-email.ts).
 */
const INSIDE = /^app\/\[locale\]\/(?:app|admin)\//;

describe("pages for everybody", () => {
  it("none of them loads Zod before anyone asks for it", { timeout: 60_000 }, () => {
    const pages = pagesIn("app").filter((page) => !INSIDE.test(page));
    expect(pages.length).toBeGreaterThan(35);
    const chains = pages.flatMap((page) => {
      const chain = firstLoad(page).get("zod");
      return chain ? [`${page}: ${chain.join(" → ")}`] : [];
    });
    expect(chains).toEqual([]);
  });
});

/** The page of an address outside the dashboard, whatever route group it stands in. */
function pageOf(name: string): string {
  const page = pagesIn("app").find((candidate) => candidate.endsWith(`/${name}/page.tsx`) && !INSIDE.test(candidate));
  if (!page) throw new Error("No such page");
  return page;
}

describe("sign-up and login before anyone has typed a letter", () => {
  const signUp = firstLoad(pageOf("signup"));
  const login = firstLoad(pageOf("login"));

  it("neither carries the account library, the store that uses it, or the drawing of a page", () => {
    for (const reached of [signUp, login]) {
      expect(reached.has("features/account/deferred-store.ts")).toBe(true);
      // The wall beside the form is drawn on the server, pictures too (auth-wall.tsx).
      const later = ["features/marketing/picture-markup.tsx", "@supabase/supabase-js", "@supabase/ssr", "features/account/supabase-store.ts", "features/account/auth/draft-thumbnail.tsx", "features/directions/poster/renderer.tsx"];
      expect(later.filter((file) => reached.has(file))).toEqual([]);
    }
  });

  it("the form knows neither the examples nor the kinds: they come when the address names one", () => {
    expect(signUp.has("features/account/auth/signup-form.tsx")).toBe(true);
    const later = ["features/account/auth/start-from.ts", "features/examples/looks.ts", "features/app/kinds.ts", "features/account/try-draft.ts"];
    expect(later.filter((file) => signUp.has(file))).toEqual([]);
  });
});

describe("the wall of the templates page", () => {
  it("has its pictures drawn by the browser's module: a server-drawn one would be downloaded by every page that fetches this one ahead", () => {
    // What a browser then downloads is looked at in e2e/home-speed-app.spec.ts.
    expect(firstLoad(pageOf("templates")).has("features/marketing/picture.tsx")).toBe(true);
  });
});
