/**
 * Who hands a caught error on (ADR 0128, H3.1): in production no window event names an error a boundary caught. The two
 * screens inside the frame tell the layout's island; the two pages drawn without that layout load the reporter
 * themselves, and only under /app and /admin.
 */
import { NextIntlClientProvider } from "next-intl";
import { createElement, type FunctionComponent } from "react";
import type * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as Flags from "@/lib/flags";
import de from "@/messages/de.json";

import { GLOBAL_COPY } from "./global-copy";

const view = vi.hoisted(() => ({ pathname: "/app", flag: true, reported: [] as unknown[][], loaded: 0 }));

// The server renderer runs no effects; here each runs at once, as the browser runs it after the first paint.
vi.mock("react", async (original) => ({ ...(await original<typeof React>()), useEffect: (effect: () => unknown) => void effect() }));
vi.mock("@/lib/flags", async (original) => ({
  ...(await original<typeof Flags>()),
  get errorReportsEnabled() {
    return view.flag;
  },
}));
vi.mock("@/features/app-mode/use-app-mode", () => ({ useAppMode: () => false, useKeepAppSignal: () => undefined }));
vi.mock("@/i18n/navigation", () => ({ usePathname: () => view.pathname, Link: "a" }));
// next/font only works inside Next's compiler.
vi.mock("@/fonts", () => ({ fontVariables: "" }));
vi.mock("./client-error/report", () => {
  view.loaded += 1;
  return { report: (...args: unknown[]) => view.reported.push(args) };
});

const { ErrorScreen } = await import("./error-screen");
const { GlobalErrorScreen } = await import("./global-error-screen");
const { default: AdminShellError } = await import("@/app/[locale]/admin/(shell)/error");
const { default: AppShellError } = await import("@/app/[locale]/app/(shell)/error");

const error = Object.assign(new TypeError("Broken"), { digest: "1234567" });
const retry = () => undefined;
const draw = <P extends object>(component: FunctionComponent<P>, props: P) =>
  renderToStaticMarkup(createElement(NextIntlClientProvider, { locale: "de", messages: de, timeZone: "Europe/Berlin", children: createElement(component, props) }));
/** Lets the import and its `then` finish. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

const heard: { type: string; error: unknown }[] = [];
beforeEach(() => {
  Object.assign(view, { pathname: "/app", flag: true, reported: [], loaded: 0 });
  heard.length = 0;
  vi.resetModules();
  vi.stubGlobal("ErrorEvent", class extends Event { error: unknown; constructor(type: string, init: { error: unknown }) { super(type); this.error = init.error; } });
  vi.stubGlobal("dispatchEvent", (event: Event & { error: unknown }) => { heard.push({ type: event.type, error: event.error }); return true; });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a screen that failed inside the frame", () => {
  it("in the dashboard: draws its message and hands the very error to the island", () => {
    expect(draw(AppShellError, { error, reset: retry })).toContain(de.app.crash.title);
    expect(heard).toEqual([{ type: "linkyo:crash", error }]);
  });

  it("in the team area: the same", () => {
    expect(draw(AdminShellError, { error, retry })).toContain(de.errors.error.title);
    expect(heard).toEqual([{ type: "linkyo:crash", error }]);
  });
});

describe("a page that failed outside the frame (ErrorScreen)", () => {
  it.each(["/app/build", "/app/welcome", "/admin"])("reports itself on %s", async (pathname) => {
    view.pathname = pathname;
    draw(ErrorScreen, { error, retry });
    await settled();
    expect(view.reported).toEqual([["page", error]]);
    expect(heard).toEqual([]);
  });

  it.each(["/", "/p/mila", "/login", "/checkout/start", "/apple"])("loads and sends nothing on %s", async (pathname) => {
    view.pathname = pathname;
    expect(draw(ErrorScreen, { error, retry })).toContain(de.errors.error.title);
    await settled();
    expect([view.loaded, view.reported]).toEqual([0, []]);
  });

  it("loads and sends nothing without the switch", async () => {
    view.flag = false;
    draw(ErrorScreen, { error, retry });
    await settled();
    expect([view.loaded, view.reported]).toEqual([0, []]);
  });
});

describe("the root layout's error page (GlobalErrorScreen)", () => {
  const show = async (pathname: string) => {
    vi.stubGlobal("location", { pathname });
    draw(GlobalErrorScreen, { copy: GLOBAL_COPY.de, locale: "de", retry, app: false, error });
    await settled();
  };

  it.each(["/de/app", "/ar/app/orders/3f2a9c1e", "/app", "/en/admin/team"])("reports itself on %s", async (pathname) => {
    await show(pathname);
    expect(view.reported).toEqual([["root", error]]);
  });

  it.each(["/", "/de", "/mila", "/de/p/mila", "/b/x", "/apple", "/de/apple", "/fr/app", "/mila/app", "/de/administrator"])("loads and sends nothing on %s", async (pathname) => {
    await show(pathname);
    expect([view.loaded, view.reported]).toEqual([0, []]);
  });

  it("loads and sends nothing without the switch", async () => {
    view.flag = false;
    await show("/de/app");
    expect([view.loaded, view.reported]).toEqual([0, []]);
  });
});
