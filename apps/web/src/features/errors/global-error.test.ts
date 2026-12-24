/**
 * Inside Linkyo's iPhone app (ADR 0087), React may render a whole document anew and drop the app's
 * `<html data-app>`: the root layout's own error page (`app/global-error.tsx`, its own <html>) and the
 * dashboard's island put it back (`useKeepAppSignal`), so the CSS and the code never disagree on app
 * mode. The global error page then offers only "try again" and the way back to the dashboard, never
 * the website (it shows the prices); a browser keeps the way to the home page.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import de from "@/messages/de.json";

import { GLOBAL_COPY } from "./global-copy";
import { GlobalErrorScreen } from "./global-error-screen";

const view = vi.hoisted(() => ({ app: false, pathname: "/de/app", kept: 0 }));

vi.mock("@/features/app-mode/use-app-mode", () => ({
  useAppMode: () => view.app,
  useKeepAppSignal: () => {
    view.kept += 1;
  },
}));
vi.mock("next/navigation", () => ({ usePathname: () => view.pathname }));
// next/font only works inside Next's compiler.
vi.mock("@/fonts", () => ({ fontVariables: "" }));
// The dashboard island's own hooks (it renders nothing outside the app).
vi.mock("@/features/account/store", () => ({ useAccount: () => ({ status: "loading" }) }));
vi.mock("@/i18n/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: () => undefined }) }));

const { default: GlobalError } = await import("@/app/global-error");
const { AppModeIsland } = await import("@/features/app-mode/app-mode-island");

beforeEach(() => {
  view.app = false;
  view.pathname = "/de/app";
  view.kept = 0;
});

/** Every link of the markup: where it leads, its words and whether the app's CSS hides it. */
function links(markup: string) {
  return [...markup.matchAll(/<a\b([^>]*)>(.*?)<\/a>/g)].map(([, attributes = "", words = ""]) => ({
    href: /href="([^"]*)"/.exec(attributes)?.[1] ?? "",
    words: words.replace(/<[^>]+>/g, ""),
    hidden: /\bdata-app-hide=/.test(attributes),
  }));
}
/** What a person sees in the app: the links its CSS does not hide. */
const shownInApp = (markup: string) => links(markup).filter((link) => !link.hidden);

describe("the root layout's error page (app/global-error.tsx)", () => {
  it.each([
    ["de", "/de/app/editor"],
    ["ar", "/ar/help"],
  ] as const)("in the app (%s): puts data-app back and leads only to the dashboard, with try again", (locale, pathname) => {
    view.app = true;
    view.pathname = pathname;
    const markup = renderToStaticMarkup(createElement(GlobalError, { error: new Error("x"), retry: () => undefined }));
    // Not a count of renders: React's development build calls the component once more to name it in a stack.
    expect(view.kept).toBeGreaterThan(0);
    expect(links(markup)).toEqual([{ href: `/${locale}/app`, words: GLOBAL_COPY[locale].dashboard, hidden: false }]);
    expect(markup).toContain(GLOBAL_COPY[locale].retry);
    expect(markup).not.toContain(GLOBAL_COPY[locale].home);
  });

  it("in a browser: the way to the home page, marked so the app's CSS would hide it", () => {
    view.pathname = "/en/app";
    const markup = renderToStaticMarkup(createElement(GlobalError, { error: new Error("x"), retry: () => undefined }));
    expect(links(markup)).toEqual([{ href: "/en", words: GLOBAL_COPY.en.home, hidden: true }]);
    expect(shownInApp(markup)).toEqual([]);
  });
});

/**
 * The page has no style sheet of its own (it would come with every page): it stands in what the failed page left. A page
 * that failed on the server has drawn nothing, but has asked the browser for its sheets (e2e/creator-css-app.spec.ts).
 */
describe("the style it stands in until the full screen is there, and for good when that cannot load", () => {
  /** The page's first drawing (a fresh copy: once loaded, the full screen would be there at once), over what the failed one left. */
  const draw = async (faces: string, asked: string[]) => {
    vi.resetModules();
    const { default: Fresh } = await import("@/app/global-error");
    vi.stubGlobal("document", {
      documentElement: { className: faces },
      querySelectorAll: () => asked.map((href) => ({ getAttribute: () => href })),
    });
    return renderToStaticMarkup(createElement(Fresh, { error: new Error("x"), retry: () => undefined }));
  };
  const sheets = (markup: string) => [...markup.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(([, href]) => href);
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("a page that failed on the server: the sheets it had asked for, and the words at once", async () => {
    const markup = await draw("", ["/_next/static/chunks/creator.css", "/_next/static/chunks/fonts.css"]);
    expect(sheets(markup)).toEqual(["/_next/static/chunks/creator.css", "/_next/static/chunks/fonts.css"]);
    expect(markup).toContain(GLOBAL_COPY.de.title);
  });

  it("a page that failed before it asked for any: nothing, rather than words without a style", async () => {
    const markup = await draw("", []);
    expect(sheets(markup)).toEqual([]);
    expect(markup).not.toContain("<h1");
  });

  it("a page that was drawn keeps its own: no second sheet, whatever else the browser has fetched ahead", async () => {
    const markup = await draw("geist_variable plex_variable", ["/_next/static/chunks/other.css"]);
    expect(sheets(markup)).toEqual([]);
    expect(markup).toContain('class="geist_variable plex_variable"');
    expect(markup).toContain(GLOBAL_COPY.de.title);
  });
});

describe("its full screen (features/errors/global-error-screen.tsx)", () => {
  it("in the app: only the dashboard; in a browser: the home page, hidden by the app's CSS", () => {
    for (const locale of ["de", "en", "ar"] as const) {
      const app = renderToStaticMarkup(createElement(GlobalErrorScreen, { copy: GLOBAL_COPY[locale], locale, retry: () => undefined, app: true, error: new Error("x") }));
      expect(links(app), locale).toEqual([{ href: `/${locale}/app`, words: GLOBAL_COPY[locale].dashboard, hidden: false }]);
      const browser = renderToStaticMarkup(createElement(GlobalErrorScreen, { copy: GLOBAL_COPY[locale], locale, retry: () => undefined, app: false, error: new Error("x") }));
      expect(links(browser), locale).toEqual([{ href: `/${locale}`, words: GLOBAL_COPY[locale].home, hidden: true }]);
    }
  });
});

/**
 * Next.js asks for the root error page's style sheets with every page (programme H1): one that brings the website's sheet
 * makes every creator's visitor load it for nothing. And a page that fails costs no more than one that works: the full
 * screen stands in the failed page's own sheet, which reads its classes (creator-sources.test.ts), and only the one for a
 * page without any sheet brings the global one (e2e/creator-css-app.spec.ts reads both in a browser).
 */
describe("what the error page costs every other page, and itself", () => {
  const imports = (file: string) => [...readFileSync(path.join(import.meta.dirname, file), "utf8").matchAll(/^import (?:[^;]*? from )?"([^"]+)";$/gm)].map(([, from]) => from);

  it("no style sheet and no typeface with every page, the global sheet only where there is none", () => {
    const page = imports("../../app/global-error.tsx");
    expect(page).toContain("@/features/errors/global-copy");
    expect(page.filter((from) => /\.css$|fonts$/.test(from ?? ""))).toEqual([]);
    const screen = imports("global-error-screen.tsx");
    expect(screen).toContain("@/fonts");
    expect(screen.filter((from) => from?.endsWith(".css"))).toEqual([]);
    expect(imports("global-error-styled.tsx")).toEqual(["@/app/globals.css"]);
  });
});

describe("the dashboard's island (AppModeIsland)", () => {
  it.each([
    [false, "a browser"],
    [true, "the app"],
  ])("puts data-app back once on its first render (%s: %s), so the code and the CSS agree", (app) => {
    view.app = app;
    renderToStaticMarkup(createElement(NextIntlClientProvider, { locale: "de", messages: de, timeZone: "Europe/Berlin", children: createElement(AppModeIsland) }));
    expect(view.kept).toBe(1);
  });
});
