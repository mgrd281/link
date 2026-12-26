import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { ProNote } from "./assistants-screen";
import { NeedsPro } from "./connect-screen";

/**
 * What an account without Pro sees where AI assistants connect (ADR 0144): on the consent screen the way to the checkout
 * and back, or, where Pro cannot be bought, that it cannot; in Settings the note and the way to the plan. In Linkyo's
 * iPhone app neither says "Pro" nor leads to a payment (ADR 0087, App Store 3.1.1).
 */

const world = vi.hoisted(() => ({ app: false, payments: true }));

vi.mock("@/features/app-mode/use-app-mode", () => ({ useAppMode: () => world.app }));
vi.mock("@/lib/flags", async (original) => ({
  ...(await original<object>()),
  get paymentsEnabled() {
    return world.payments;
  },
}));
// Node has no router: links render plain.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }: { href: string; children?: ReactNode }) => createElement("a", { href }, children),
  useRouter: () => ({ replace: () => undefined }),
  usePathname: () => "/",
}));

const FILES = { de, en, ar } as const;
type Locale = keyof typeof FILES;
const LOCALES = Object.keys(FILES) as Locale[];
const ID = "R".repeat(32);

const markup = (locale: Locale, node: ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={FILES[locale]} timeZone="UTC">
      {node}
    </NextIntlClientProvider>,
  );
const words = (html: string) => html.replace(/<[^>]+>/g, "").replaceAll("&#x27;", "'");
const plain = (message: string) => message.replace(/<[^>]+>/g, "");

beforeEach(() => {
  world.app = false;
  world.payments = true;
});

describe("the consent screen without Pro", () => {
  const screen = (locale: Locale, waiting = false) =>
    markup(
      locale,
      <NeedsPro requestId={ID} waiting={waiting}>
        <button>cancel</button>
      </NeedsPro>,
    );

  it.each(LOCALES)("says that connecting is part of Pro, leads to the checkout with the way back, and keeps the way out (%s)", (locale) => {
    const html = screen(locale);
    const m = FILES[locale].app.assistants.consent.pro;
    expect(words(html)).toContain(plain(m.title));
    expect(words(html)).toContain(plain(m.body));
    expect(html).toContain(`href="/${locale}/checkout/pro?connect=${ID}"`);
    expect(html).toContain("cancel");
  });

  it.each(LOCALES)("offers no checkout where Pro cannot be bought, nor while a payment is being confirmed (%s)", (locale) => {
    const m = FILES[locale].app.assistants.consent.pro;
    const waiting = screen(locale, true);
    expect(words(waiting)).toContain(plain(m.waitingTitle));
    expect(waiting).not.toContain("/checkout/");
    world.payments = false;
    const off = screen(locale);
    expect(words(off)).toContain(plain(m.soon));
    expect(off).not.toContain("/checkout/");
  });

  it.each(LOCALES)('says neither "Pro" nor a way to pay in the iPhone app (%s)', (locale) => {
    world.app = true;
    for (const html of [screen(locale), screen(locale, true)]) {
      expect(words(html)).toContain(plain(FILES[locale].app.assistants.consent.pro.app));
      expect(words(html)).not.toMatch(/\bPro\b/);
      expect(html).not.toContain("/checkout/");
      expect(html).toContain("cancel");
    }
  });
});

describe("Settings › KI-Assistenten without Pro", () => {
  it.each(LOCALES)("names Pro and leads to the plan; connections made before are said to be paused (%s)", (locale) => {
    const m = FILES[locale].app.assistants.pro;
    const none = markup(locale, <ProNote paused={false} />);
    expect(words(none)).toContain(plain(m.title));
    expect(words(none)).toContain(plain(m.body));
    expect(none).toContain('href="/app/settings/plan"');
    expect(words(markup(locale, <ProNote paused />))).toContain(plain(m.paused));
  });

  it.each(LOCALES)('leaves the word "Pro" out in the iPhone app (%s)', (locale) => {
    world.app = true;
    for (const paused of [false, true]) {
      const text = words(markup(locale, <ProNote paused={paused} />));
      expect(text).toContain(plain(FILES[locale].app.assistants.pro.appOnly));
      expect(text).not.toMatch(/\bPro\b/);
    }
  });
});
