import { NextIntlClientProvider } from "next-intl";
import { use } from "react";
import { renderToStaticMarkup } from "react-dom/server";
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
const draw = (locale: keyof typeof FILES) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={FILES[locale]} timeZone="Europe/Berlin">
      <GermanOnlyLink />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  world.query = null;
});

describe("the way to the German checkout", () => {
  for (const locale of ["en", "ar"] as const)
    for (const path of ["/checkout/pro", "/checkout/service", "/checkout/done"])
      it(`/${locale}${path}: is there before the script runs, the same button with the query once it does`, () => {
        world.path = `/${locale}${path}`;
        const ahead = draw(locale);
        expect(ahead).toContain(`href="/de${path}"`);
        expect(ahead).toContain(FILES[locale].checkout.germanOnly.cta);
        world.query = "package=start&from=home";
        const here = draw(locale);
        expect(here).toContain(`href="/de${path}?package=start&amp;from=home"`);
        expect(here.replace("?package=start&amp;from=home", "")).toBe(ahead);
      });
});
