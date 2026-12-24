import { NextIntlClientProvider } from "next-intl";
import { use } from "react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import en from "@/messages/en.json";

import { GermanOnlyLink } from "./checkout-summary";

/** `query` null: the page as it is built ahead, where nobody knows the query and asking for it waits for the browser. */
const world = vi.hoisted((): { path: string; query: string | null; never: Promise<never> } => ({ path: "", query: null, never: new Promise(() => undefined) }));
vi.mock("@/i18n/navigation", () => ({ Link: "a" }));
vi.mock("next/navigation", () => ({
  usePathname: () => world.path,
  useSearchParams: () => (world.query === null ? use(world.never) : new URLSearchParams(world.query)),
}));

const FILES = { en, ar } as const;
const draw = (locale: keyof typeof FILES, render = renderToStaticMarkup) =>
  render(
    <NextIntlClientProvider locale={locale} messages={FILES[locale]} timeZone="Europe/Berlin">
      <GermanOnlyLink />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  world.query = null;
});

describe("the way to the German checkout", () => {
  for (const locale of ["en", "ar"] as const) {
    for (const path of ["/checkout/service", "/checkout/done"])
      it(`/${locale}${path}: is there at once, the same button with the query once the server knows it`, () => {
        world.path = `/${locale}${path}`;
        const ahead = draw(locale);
        expect(ahead).toContain(`href="/de${path}"`);
        expect(ahead).toContain(FILES[locale].checkout.germanOnly.cta);
        world.query = "package=start&from=home";
        const here = draw(locale);
        expect(here).toContain(`href="/de${path}?package=start&amp;from=home"`);
        expect(here.replace("?package=start&amp;from=home", "")).toBe(ahead);
      });

    // One element from the page built ahead to the running script (e2e/stub-app.spec.ts): never a boundary's fallback,
    // which React throws away with the focus on it.
    it(`/${locale}/checkout/pro: is there in the page built ahead, and waits for nothing`, () => {
      world.path = `/${locale}/checkout/pro`;
      // With React's own marks of a boundary, which the other form leaves out.
      const ahead = draw(locale, renderToString);
      expect(ahead).toContain('href="/de/checkout/pro"');
      expect(ahead).toContain(FILES[locale].checkout.germanOnly.cta);
      expect(ahead).not.toMatch(/<!--\$/);
    });
  }
});
